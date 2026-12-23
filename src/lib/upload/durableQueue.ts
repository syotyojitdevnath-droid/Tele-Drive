/**
 * Keeps unfinished uploads across app restarts.
 *
 * Android can end the app at any moment, so the list of unfinished uploads is written to a small file
 * whenever it changes. After the next start, once the drive is loaded, each saved upload is compared
 * with the drive: one that had already arrived is dropped, the others go back into the queue and
 * continue from their last confirmed part.
 *
 * Only uploads that can be read again are saved. A browser `File` cannot be reopened after a restart.
 */
import { invoke } from "@tauri-apps/api/core";
import { logger } from "@/lib/logger";
import { isTauriRuntime } from "@/lib/runtime/bridge";
import { currentChannelId } from "@/lib/telegram/currentChannel";
import { useFileStore } from "@/stores/fileStore";
import type { TeleFile, UploadItem } from "../types";
import { normalizeFolderPath } from "../utils";
import { pauseUploads, uploadsPausedBy } from "./uploadManager";
import { closeSource, sourcePathOf } from "./uploadSource";

export interface SavedUpload {
  id: string;
  name: string;
  size: number;
  type: string;
  path: string;
  folderPath: string;
  addedAt: number;
  channelId: string;
  /** Set when the upload had already failed for good, so that the user can still see it. */
  error?: string;
}

export interface SavedQueue {
  /** The user had paused the uploads, so they must not start by themselves after a restart. */
  paused: boolean;
  uploads: SavedUpload[];
}

const VERSION = 1;
const EMPTY: SavedQueue = { paused: false, uploads: [] };
/** Clocks of the phone and of Telegram may differ a little. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;

export function toSavedUpload(item: UploadItem, channelId: string): SavedUpload | null {
  const path = sourcePathOf(item);
  if (!path || item.status === "done") return null;
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    type: (item.file as { type?: string } | undefined)?.type ?? "",
    path,
    folderPath: normalizeFolderPath(item.folderPath),
    addedAt: item.addedAt ?? 0,
    channelId: item.channelId ?? channelId,
    ...(item.status === "error" ? { error: item.error ?? "" } : {}),
  };
}

function isSavedUpload(value: unknown): value is SavedUpload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    ["id", "name", "path", "folderPath", "channelId", "type"].every((key) => typeof v[key] === "string") &&
    typeof v.size === "number" && v.size >= 0 &&
    typeof v.addedAt === "number" &&
    (v.id as string).length > 0 && (v.path as string).length > 0
  );
}

/** Reads the saved list. A damaged file gives an empty list instead of stopping the app. */
export function parseSavedQueue(json: string | null): SavedQueue {
  if (!json) return EMPTY;
  try {
    const data = JSON.parse(json) as { version?: unknown; paused?: unknown; uploads?: unknown };
    if (data?.version !== VERSION || !Array.isArray(data.uploads)) return EMPTY;
    return { paused: data.paused === true, uploads: data.uploads.filter(isSavedUpload) };
  } catch {
    return EMPTY;
  }
}

export function serializeQueue(queue: SavedQueue): string {
  return JSON.stringify({ version: VERSION, ...queue });
}

/** True when the drive already contains this upload: it finished just before the app was stopped. */
export function hasArrived(upload: SavedUpload, files: TeleFile[]): boolean {
  return files.some(
    (file) =>
      !file.trashed &&
      Number(file.messageId) > 0 &&
      file.name === upload.name &&
      (file.enc?.plainSize ?? file.size) === upload.size &&
      normalizeFolderPath(file.folderPath) === upload.folderPath &&
      file.uploadedAt >= upload.addedAt - CLOCK_TOLERANCE_MS,
  );
}

export interface RestorePlan {
  restore: UploadItem[];
  /** Not needed any more: already in the drive, or queued for another account. */
  drop: SavedUpload[];
}

export function planRestore(
  saved: SavedUpload[],
  context: { channelId: string; files: TeleFile[]; queue: UploadItem[] },
): RestorePlan {
  const known = new Set(context.queue.map((item) => item.id));
  const plan: RestorePlan = { restore: [], drop: [] };
  for (const upload of saved) {
    if (known.has(upload.id)) continue;
    known.add(upload.id);
    if (upload.channelId !== context.channelId || hasArrived(upload, context.files)) {
      plan.drop.push(upload);
      continue;
    }
    const failed = upload.error !== undefined;
    plan.restore.push({
      id: upload.id,
      name: upload.name,
      size: upload.size,
      progress: 0,
      status: failed ? "error" : "pending",
      file: { name: upload.name, size: upload.size, path: upload.path, type: upload.type },
      folderPath: upload.folderPath,
      addedAt: upload.addedAt,
      channelId: upload.channelId,
      ...(failed ? { error: upload.error } : {}),
    });
  }
  return plan;
}

// ─── Saving and restoring ──────────────────────────────────────────────────

/** Uploads of the last run that are not back in the queue yet. They stay in the file until then. */
let notRestored: SavedUpload[] = [];
let wasPaused = false;
let lastSaved: string | null = null;
let writes: Promise<void> = Promise.resolve();
let stopSaving: (() => void) | null = null;

/** Changes when an upload is added, removed, finished, fails or is paused, not with every progress step. */
function queueShape(queue: UploadItem[]): string {
  return `${uploadsPausedBy()}|` + queue.map((item) => `${item.id}:${item.status === "uploading" ? "pending" : item.status}:${item.size}`).join("|");
}

async function writeQueue(channelId: string): Promise<void> {
  const current = useFileStore
    .getState()
    .uploadQueue.map((item) => toSavedUpload(item, channelId))
    .filter((upload): upload is SavedUpload => upload !== null);
  const ids = new Set(current.map((upload) => upload.id));
  const json = serializeQueue({
    paused: uploadsPausedBy() === "user" || (wasPaused && notRestored.length > 0),
    uploads: [...notRestored.filter((upload) => !ids.has(upload.id)), ...current],
  });
  if (json === lastSaved) return;
  await invoke("save_upload_queue", { json });
  lastSaved = json;
}

/** Starts saving changes. Call it once the user is signed in. Returns a function that stops it. */
export async function startDurableQueue(): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  stopSaving?.();
  const channelId = await currentChannelId();
  if (!channelId) return () => {};
  const saved = parseSavedQueue(await invoke<string | null>("load_upload_queue").catch(() => null));
  notRestored = saved.uploads;
  wasPaused = saved.paused;

  let shape = "";
  const save = () => {
    writes = writes
      .then(() => writeQueue(channelId))
      .catch((err) => logger.warn("[durableQueue] could not save the upload queue:", err));
  };
  const onChange = () => {
    const next = queueShape(useFileStore.getState().uploadQueue);
    if (next === shape) return;
    shape = next;
    save();
  };
  const unsubscribe = useFileStore.subscribe(onChange);
  onChange();
  const stop = () => {
    unsubscribe();
    if (stopSaving === stop) stopSaving = null;
  };
  stopSaving = stop;
  return stop;
}

/** Puts the uploads of the last run back into the queue. Call it when the drive is loaded. */
export async function restoreDurableQueue(): Promise<number> {
  if (notRestored.length === 0) return 0;
  const channelId = await currentChannelId();
  if (!channelId) return 0;
  const { files, uploadQueue } = useFileStore.getState();
  const { restore, drop } = planRestore(notRestored, { channelId, files, queue: uploadQueue });
  notRestored = [];
  for (const upload of drop) void closeSource(upload.path, true);
  if (restore.length > 0) {
    useFileStore.setState((state) => ({ uploadQueue: [...state.uploadQueue, ...restore] }));
    if (wasPaused) pauseUploads("user");
  }
  wasPaused = false;
  return restore.filter((item) => item.status === "pending").length;
}

/** Forgets every saved upload, for example on logout. */
export async function clearDurableQueue(): Promise<void> {
  const forgotten = notRestored;
  notRestored = [];
  wasPaused = false;
  for (const upload of forgotten) void closeSource(upload.path, true);
  if (!isTauriRuntime()) return;
  writes = writes.then(async () => {
    const json = serializeQueue(EMPTY);
    await invoke("save_upload_queue", { json });
    lastSaved = json;
  }).catch((err) => logger.warn("[durableQueue] could not clear the upload queue:", err));
  await writes;
}

export function resetDurableQueueForTests(): void {
  stopSaving?.();
  notRestored = [];
  wasPaused = false;
  lastSaved = null;
  writes = Promise.resolve();
}
