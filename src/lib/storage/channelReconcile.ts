/**
 * Rebuilds drive entries from the Telegram messages that actually hold the bytes.
 *
 * The index is a cache. After a reinstall it can be an older or partial snapshot.
 * This scan pages through the channel until it ends (or a page fails) and adds any
 * TeleDrive file that is not already listed, not tombstoned, and not a replaced
 * older version. It never deletes a Telegram message and never drops a file the
 * store already has.
 */
import { Api } from "telegram";
import { logger } from "@/lib/logger";
import { getClient } from "../telegram/client";
import { isIndexReady } from "../telegram/indexReadiness";
import { getReplacedMessageIds, getFileMessageIds } from "../files/segmentHelpers";
import { normalizeFolderPath } from "../utils";
import type { TeleFile } from "../types";
import { useFileStore } from "../../stores/fileStore";
import { enqueueSave } from "./indexQueue";
import { reconstructMissingFolders, resolveChannelInputPeer, withTimeout } from "./metadataStore";
import { filterDeletedMessages, getDeletedMessageIds } from "./tombstones";

const PAGE_SIZE = 100;
/** Safety cap. A normal library finishes because a short page ends the scan. */
const MAX_MESSAGES = 50_000;
const PAGE_TIMEOUT_MS = 12_000;

export interface ReconcileReport {
  added: number;
  scanned: number;
  /** False when a page failed or the cap was hit. The files already found are kept. */
  complete: boolean;
}

export function fileFromChannelMessage(msg: any, channelId: string): TeleFile | null {
  const caption = String(msg?.message ?? msg?.text ?? "").trim();
  if (!caption.startsWith("teledrive_file:")) return null;
  if (caption.startsWith("teledrive_file_part:")) return null;

  let folderPath = "/";
  let captionName = "";
  try {
    const meta = JSON.parse(caption.slice("teledrive_file:".length));
    if (!meta || typeof meta.folder !== "string") return null;
    folderPath = normalizeFolderPath(meta.folder);
    if (typeof meta.name === "string") captionName = meta.name.trim();
  } catch {
    return null;
  }

  const messageId = Number(msg?.id);
  if (!Number.isFinite(messageId) || messageId <= 0) return null;

  const doc = msg?.media?.document;
  const photo = msg?.media?.photo;
  if (!doc && !photo) return null;

  let name = captionName;
  let size = 0;
  let mime = "application/octet-stream";
  if (doc) {
    const attributes = Array.isArray(doc.attributes) ? doc.attributes : [];
    const filenameAttr = attributes.find(
      (attr: any) =>
        attr?.className === "DocumentAttributeFilename" ||
        attr?._ === "documentAttributeFilename",
    );
    if (!name && typeof filenameAttr?.fileName === "string") name = filenameAttr.fileName.trim();
    size = Number(doc.size) || 0;
    mime = doc.mimeType || mime;
  } else if (photo) {
    mime = "image/jpeg";
    const sizes = Array.isArray(photo.sizes) ? photo.sizes : [];
    for (const item of sizes) {
      const n = Number(item?.size);
      if (Number.isFinite(n) && n > size) size = n;
    }
  }
  if (!name) name = `file-${messageId}`;

  return {
    id: `recovered_${messageId}`,
    name,
    size,
    mime,
    folderPath,
    messageId,
    channelId,
    uploadedAt: (Number(msg.date) || 0) * 1000,
    starred: false,
    trashed: false,
    archived: false,
  };
}

/**
 * Files from `found` that the current catalog does not already account for.
 * Exported for tests.
 */
export function selectMissingChannelFiles(
  existing: TeleFile[],
  found: TeleFile[],
  tombstones: ReadonlySet<number>,
): TeleFile[] {
  const present = new Set<number>();
  for (const file of existing) {
    for (const id of getFileMessageIds(file)) present.add(id);
  }
  for (const id of getReplacedMessageIds(existing)) present.add(id);
  const out: TeleFile[] = [];
  const seen = new Set<number>();
  for (const file of found) {
    const id = Number(file.messageId);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id) || present.has(id) || tombstones.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(file);
  }
  return out;
}

async function readFilter(
  client: any,
  peer: any,
  filter: Api.TypeMessagesFilter,
): Promise<{ messages: any[]; complete: boolean }> {
  const messages: any[] = [];
  let offsetId = 0;
  let complete = true;
  while (messages.length < MAX_MESSAGES) {
    let page: any[] = [];
    try {
      page = await withTimeout(
        client.getMessages(peer, {
          filter,
          limit: PAGE_SIZE,
          ...(offsetId > 0 ? { offsetId } : {}),
        }),
        PAGE_TIMEOUT_MS,
        "reconcile.getMessages",
      );
    } catch (err) {
      logger.warn("[reconcile] page failed; keeping files already read:", err);
      complete = false;
      break;
    }
    if (!Array.isArray(page) || page.length === 0) break;
    let oldest = 0;
    for (const msg of page) {
      const id = Number(msg?.id);
      if (Number.isFinite(id) && id > 0) oldest = oldest === 0 ? id : Math.min(oldest, id);
      messages.push(msg);
    }
    if (oldest === 0 || oldest === offsetId) break;
    offsetId = oldest;
    if (page.length < PAGE_SIZE) break;
  }
  if (messages.length >= MAX_MESSAGES) complete = false;
  return { messages, complete };
}

let running: Promise<ReconcileReport> | null = null;

/**
 * One scan at a time per session. Safe to call from bootstrap and from a later sync.
 * Does not remove files and does not delete Telegram messages.
 */
export function reconcileChannelFiles(channelId: string): Promise<ReconcileReport> {
  if (running) return running;
  running = runReconcile(channelId).finally(() => {
    running = null;
  });
  return running;
}

async function runReconcile(channelId: string): Promise<ReconcileReport> {
  const client = getClient();
  const peer = await resolveChannelInputPeer(channelId);
  const documents = await readFilter(client, peer, new Api.InputMessagesFilterDocument());
  const PhotoFilter =
    (Api as { InputMessagesFilterPhotos?: new () => Api.TypeMessagesFilter }).InputMessagesFilterPhotos ??
    (Api as { InputMessagesFilterPhoto?: new () => Api.TypeMessagesFilter }).InputMessagesFilterPhoto;
  const photos = PhotoFilter
    ? await readFilter(client, peer, new PhotoFilter())
    : { messages: [] as any[], complete: true };
  const found: TeleFile[] = [];
  for (const msg of [...documents.messages, ...photos.messages]) {
    const file = fileFromChannelMessage(msg, channelId);
    if (file) found.push(file);
  }
  const existing = useFileStore.getState().files;
  const missing = selectMissingChannelFiles(existing, found, getDeletedMessageIds(channelId));
  if (missing.length > 0) {
    const { healedFiles } = reconstructMissingFolders([...existing, ...missing], channelId);
    const next = filterDeletedMessages(channelId, healedFiles);
    useFileStore.getState().setFiles(next);
    if (isIndexReady()) {
      // Union only. enqueueSave writes the store as it is now, which still
      // contains every file that was already visible.
      void enqueueSave(channelId, useFileStore.getState().files).catch((err) => {
        logger.warn("[reconcile] catalog save will retry:", err);
      });
    }
    logger.log(`[reconcile] restored ${missing.length} file(s) missing from the index`);
  }
  const complete = documents.complete && photos.complete;
  if (!complete) {
    logger.warn(
      `[reconcile] channel scan stopped early after ${documents.messages.length + photos.messages.length} messages`,
    );
  }
  return {
    added: missing.length,
    scanned: documents.messages.length + photos.messages.length,
    complete,
  };
}
