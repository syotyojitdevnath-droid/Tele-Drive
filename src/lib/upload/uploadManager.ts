import { invoke } from "@tauri-apps/api/core";
import { logger } from "@/lib/logger";
import { toast } from "sonner";
import i18n from "@/i18n";

import { useAuthStore } from "../../stores/authStore";
import { useFileStore } from "../../stores/fileStore";
import { isIndexReady } from "../telegram/indexReadiness";
import { logEvent } from "../events";
import { channelIdKey, getSecret, VAULT_KEY_CHANNEL_ID } from "../secure/vault";
import { isContentUri } from "../native/androidBridge";
import { enqueueSave } from "../storage/indexQueue";
import {
  findFoldersByPath,
  folderIdForPath,
  loadIndex,
  reconstructMissingFolders,
} from "../storage/metadataStore";
import { getClient } from "../telegram/client";
import {
  isHashedUploadResult,
  uploadFileToTelegram,
} from "../telegram/uploader";
import { isUploadStalled } from "./uploadStall";
import { appendMissing, mergeIndexSnapshots } from "../storage/snapshotUnion";
import { TeleFile, UploadItem } from "../types";
import { normalizeFolderPath } from "../utils";
import {
  joinVirtualFolderPath,
  resolveRelativeUploadFolder,
} from "./droppedFiles";
import {
  generateUploadThumbnail,
  seedThumbnailCache,
} from "../files/thumbnails";
import { buildUploadCheckpointKey, clearUploadCheckpoint } from "./uploadCheckpoints";
import { decideAfterFailure } from "./uploadPolicy";
import {
  closeSource,
  nativeThumbnail,
  prepareSource,
  sourceKeyOf,
  sourcePathOf,
} from "./uploadSource";
import {
  cloneTelegramFileMessages,
  computeUploadSourceSha256,
  findUploadDuplicateMatch,
  hasUploadDuplicateSizeCandidate,
  MANUAL_UPLOAD_HASH_CAP_BYTES,
} from "./dedupeCheck";

// ---------------------------------------------------------------------------
// MIME type inference from file extension
// Used when the OS/browser does not provide a MIME type (e.g. Tauri native pick)
// ---------------------------------------------------------------------------
const EXTENSION_MIME_MAP: Record<string, string> = {
  // Images
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  bmp: "image/bmp", webp: "image/webp", svg: "image/svg+xml", tiff: "image/tiff",
  tif: "image/tiff", heic: "image/heic", heif: "image/heif", ico: "image/x-icon",
  psd: "image/vnd.adobe.photoshop", ai: "application/postscript",

  // Videos
  mp4: "video/mp4", mkv: "video/x-matroska", avi: "video/x-msvideo",
  mov: "video/quicktime", wmv: "video/x-ms-wmv", flv: "video/x-flv",
  webm: "video/webm", m4v: "video/x-m4v", "3gp": "video/3gpp",
  mpeg: "video/mpeg", mpg: "video/mpeg",

  // Audio
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4",
  flac: "audio/flac", aac: "audio/aac", wma: "audio/x-ms-wma", opus: "audio/opus",
  amr: "audio/amr",

  // Documents
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  epub: "application/epub+zip",
  pages: "application/vnd.apple.pages",
  numbers: "application/vnd.apple.numbers",
  key: "application/vnd.apple.keynote",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  rtf: "application/rtf",

  // Code / Text
  html: "text/html", htm: "text/html", css: "text/css",
  js: "text/javascript", ts: "text/typescript", jsx: "text/javascript",
  tsx: "text/typescript", json: "application/json", xml: "application/xml",
  yaml: "text/yaml", yml: "text/yaml",
  py: "text/x-python", go: "text/x-go", rs: "text/x-rust",
  c: "text/x-c", cpp: "text/x-c++", h: "text/x-c", cs: "text/x-csharp",
  java: "text/x-java-source", rb: "text/x-ruby", sh: "application/x-sh",
  bat: "application/x-bat", ps1: "application/x-powershell",
  sql: "application/sql", ini: "text/plain", conf: "text/plain",

  // Archives
  zip: "application/zip", rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed", tar: "application/x-tar",
  gz: "application/gzip", bz2: "application/x-bzip2",
  xz: "application/x-xz", iso: "application/x-iso9660-image",
  dmg: "application/x-apple-diskimage",
};

export function getMimeFromExtension(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_MAP[ext] ?? "application/octet-stream";
}

let uploadCommitChain = Promise.resolve();
let indexSaveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let activeSavingChannelId: string | null = null;

/**
 * Persists the latest confirmed catalog. IndexQueue already coalesces
 * overlapping snapshots into one Telegram write, so this must not wait.
 * The old 1500ms debounce ran while every item was still `uploading`, so a
 * batch that never paused never enqueued — reopening the folder then showed
 * only the last snapshot that had a quiet gap.
 */
export function scheduleUploadIndexSave(
  channelId: string,
  _immediate = false,
  files?: TeleFile[],
): void {
  activeSavingChannelId = channelId;
  if (indexSaveDebounceTimer) {
    clearTimeout(indexSaveDebounceTimer);
    indexSaveDebounceTimer = null;
  }

  const targetChannel = activeSavingChannelId || channelId;
  const requested = files && files.length > 0 ? files : useFileStore.getState().files;
  // If this call is holding a short snapshot, keep confirmed files that are
  // still in the live store. A real delete updates the store first, so those
  // ids are not put back.
  const currentFiles = mergeIndexSnapshots(requested, useFileStore.getState().files, null);
  if (!targetChannel || currentFiles.length === 0) return;

  const queueState = useFileStore.getState().indexQueueState;
  if (queueState === "idle" || queueState === "syncing-remote") {
    useFileStore.getState().setIndexQueueState("saving");
  }
  // Local cache first, so a kill before Telegram answers can still restore.
  useFileStore.getState().flushFileCacheNow();
  void enqueueSave(targetChannel, currentFiles).catch((err) => {
    logger.warn("[uploadManager] Coalesced index save error:", err);
  });
}

/**
 * Serializes the in-memory store commit across parallel uploads.
 * Prevents race conditions where concurrent uploads finish around the same millisecond
 * and overwrite each other's optimistic state array.
 *
 * With `save: false` the caller saves the index itself, for example once for several files.
 */
export async function commitUploadedFileToStore(
  channelId: string,
  newFile: TeleFile,
  { save = true }: { save?: boolean } = {},
): Promise<TeleFile[]> {
  return new Promise<TeleFile[]>((resolve, reject) => {
    uploadCommitChain = uploadCommitChain
      .catch(() => {})
      .then(async () => {
        try {
          // The bytes are already on Telegram. If the index is not ready we
          // still keep the new entry visible locally; persistence happens once
          // discovery is ready (pending snapshot + healing save cover it).
          let existingFiles = useFileStore.getState().files;
          if (existingFiles.length === 0 && isIndexReady()) {
            try {
              const loaded = await loadIndex(channelId);
              // A commit that landed during the await must not be replaced
              // by the older remote list.
              existingFiles = appendMissing(loaded, useFileStore.getState().files);
            } catch (err) {
              logger.warn("[uploadManager] Direct loadIndex fallback error:", err);
            }
          }

          // Build optimistic state, avoiding duplicates by id and messageId
          const baseFiles = existingFiles.filter(
            (f) =>
              f.id !== newFile.id &&
              (!f.messageId || !newFile.messageId || Number(f.messageId) !== Number(newFile.messageId))
          );
          const rawFiles = [...baseFiles, newFile];

          // Reconstruct parent virtual folders dynamically for any user folder path so they exist in the file tree
          const { healedFiles } = reconstructMissingFolders(rawFiles, channelId);

          useFileStore.getState().setFiles(healedFiles);

          // Schedule debounced / coalesced index persistence to Telegram.
          // `enqueueSave` rejects while the index is not ready; the catch in
          // `runSave` logs it and the healing save after discovery persists it.
          if (save) scheduleUploadIndexSave(channelId, true, healedFiles);

          resolve(healedFiles);
        } catch (err) {
          reject(err);
        }
      });
  });
}

let isProcessing = false;
/** Set when processQueue is asked to run while a pass is already in flight. */
let processAgain = false;
let queueRetryTimer: ReturnType<typeof setTimeout> | null = null;
let queueRetryAt = 0;

/** Runs the queue again after `delayMs`. When several waits overlap, the earliest one counts. */
function scheduleQueueRetry(delayMs = 5000): void {
  const at = Date.now() + delayMs;
  if (queueRetryTimer) {
    if (queueRetryAt <= at) return;
    clearTimeout(queueRetryTimer);
  }
  queueRetryAt = at;
  queueRetryTimer = setTimeout(() => {
    queueRetryTimer = null;
    if (!useAuthStore.getState().isAuthenticated) return;
    void processQueue();
  }, delayMs);
}

// ─── Upload slots ──────────────────────────────────────────────────────────

/** More parallel uploads than this trigger Telegram's FLOOD_WAIT on a single session. */
const MAX_CONCURRENT_UPLOADS = 2;
/** Slots taken by uploads that do not come from this queue. */
let borrowedSlots = 0;

function openSlots(queue: UploadItem[]): number {
  const uploading = queue.filter((item) => item.status === "uploading").length;
  const free = MAX_CONCURRENT_UPLOADS - uploading - borrowedSlots;
  // An upload the user starts never has to wait for Folder Sync alone.
  return uploading === 0 ? Math.max(1, free) : free;
}

/**
 * Runs one upload that is not in the queue, such as a Folder Sync file, within the shared limit.
 * Uploads the user started go first.
 */
export async function withUploadSlot<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  await new Promise<void>((resolve, reject) => {
    let unsubscribe: (() => void) | null = null;
    let isSettled = false;
    const settle = (finish: () => void) => {
      if (isSettled) return;
      isSettled = true;
      unsubscribe?.();
      signal?.removeEventListener("abort", check);
      finish();
    };
    const check = () => {
      if (signal?.aborted) {
        settle(() => reject(new DOMException("Upload stopped", "AbortError")));
        return;
      }
      const { uploadQueue } = useFileStore.getState();
      const uploading = uploadQueue.filter((item) => item.status === "uploading").length;
      const isUserWaiting = uploadQueue.some((item) => item.status === "pending" && !item.waitReason);
      if (isUserWaiting || uploading + borrowedSlots >= MAX_CONCURRENT_UPLOADS) return;
      borrowedSlots++;
      settle(resolve);
    };
    unsubscribe = useFileStore.subscribe(check);
    signal?.addEventListener("abort", check);
    check();
  });
  try {
    return await run();
  } finally {
    borrowedSlots--;
    void processQueue();
  }
}

// ─── Pause, resume and cancel ──────────────────────────────────────────────

/** One controller per running upload. */
const running = new Map<string, { controller: AbortController; checkpointKey?: string; lastProgressAt: number }>();
const cancelled = new Set<string>();
/** The user's pause lasts until the user resumes. Android's pause ends when the app is opened again. */
export type PausedBy = "user" | "system";
let pausedBy: PausedBy | null = null;

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function uploadsPausedBy(): PausedBy | null {
  return pausedBy;
}

/**
 * Stops all uploads and keeps them in the queue. Parts that Telegram already has are not sent again
 * when the uploads resume.
 */
export function pauseUploads(by: PausedBy = "user"): void {
  if (pausedBy !== "user") pausedBy = by;
  const { uploadQueue, updateQueueItem } = useFileStore.getState();
  for (const item of uploadQueue) {
    if (item.status === "pending") updateQueueItem(item.id, { waitReason: "paused" });
  }
  for (const { controller } of running.values()) controller.abort();
}

export function resumeUploads(): void {
  pausedBy = null;
  const { uploadQueue, updateQueueItem } = useFileStore.getState();
  for (const item of uploadQueue) {
    if (item.status === "pending" && item.waitReason) {
      updateQueueItem(item.id, { waitReason: undefined, nextAttemptAt: undefined });
    }
  }
  void processQueue();
}

/** Starts uploads that were waiting for a network. Paused uploads stay paused. */
export function resumeAfterNetworkReturns(): void {
  const { uploadQueue, updateQueueItem } = useFileStore.getState();
  for (const item of uploadQueue) {
    if (item.status === "pending" && (item.waitReason === "network" || item.waitReason === "retry")) {
      updateQueueItem(item.id, { waitReason: undefined, nextAttemptAt: undefined });
    }
  }
  void processQueue();
}

/** Removes one upload for good. The file on the phone or computer is not touched. */
export function cancelUploadItem(itemId: string): void {
  const store = useFileStore.getState();
  const item = store.uploadQueue.find((entry) => entry.id === itemId);
  if (!item) return;
  const active = running.get(itemId);
  if (active) {
    cancelled.add(itemId);
    active.controller.abort();
  } else {
    void closeSource(sourcePathOf(item), true);
  }
  store.removeFromQueue(itemId);
}

/** Drops finished and failed entries from the panel. Uploads that still have to run stay. */
export function clearFinishedUploads(): void {
  const { uploadQueue } = useFileStore.getState();
  for (const item of uploadQueue) {
    if (item.status === "error") void closeSource(sourcePathOf(item), true);
  }
  useFileStore.setState({
    uploadQueue: uploadQueue.filter((item) => item.status === "pending" || item.status === "uploading"),
  });
}

/** Ends every upload, for example on logout. */
export function cancelAllUploads(): void {
  for (const item of useFileStore.getState().uploadQueue) cancelUploadItem(item.id);
  useFileStore.getState().clearQueue();
  pausedBy = null;
}

/** Decides what happens to an upload that ended without a result. */
function settleStoppedUpload(item: UploadItem, err: unknown): "gone" | "waiting" | "failed" {
  const { uploadQueue, updateQueueItem } = useFileStore.getState();
  if (cancelled.delete(item.id)) return "gone";
  const current = uploadQueue.find((entry) => entry.id === item.id);
  if (!current) return "gone";
  const idle = { status: "pending" as const, speed: undefined, eta: undefined, error: undefined };
  if (pausedBy || (err as { name?: string } | null)?.name === "AbortError") {
    updateQueueItem(item.id, { ...idle, waitReason: pausedBy ? "paused" : undefined });
    return "waiting";
  }
  const action = decideAfterFailure(err, { online: isOnline(), retries: current.retries ?? 0 });
  if (action.kind === "wait-for-network") {
    updateQueueItem(item.id, { ...idle, waitReason: "network" });
    return "waiting";
  }
  if (action.kind === "retry") {
    updateQueueItem(item.id, {
      ...idle,
      waitReason: "retry",
      nextAttemptAt: Date.now() + action.delayMs,
      retries: (current.retries ?? 0) + 1,
    });
    scheduleQueueRetry(action.delayMs);
    return "waiting";
  }
  return "failed";
}

/**
 * Triggers the upload queue processor.
 * Starts pending uploads until the shared limit is reached.
 */
export async function processQueue(): Promise<void> {
  // A wake-up that arrives while we are awaiting the vault must not be dropped.
  if (isProcessing) {
    processAgain = true;
    return;
  }
  isProcessing = true;
  processAgain = false;

  try {
    const { uploadQueue, updateQueueItem, bootstrapComplete } =
      useFileStore.getState();

    if (pausedBy) {
      isProcessing = false;
      return;
    }
    const now = Date.now();
    const waitingItems = uploadQueue.filter((item) => item.status === "pending");
    const pendingItems = waitingItems.filter((item) => (item.nextAttemptAt ?? 0) <= now);
    const uploadingItems = uploadQueue.filter((item) => item.status === "uploading");

    // A hung worker must not hold a slot forever. Aborting returns the item
    // to pending (see settleStoppedUpload) so the next file can start.
    for (const item of uploadingItems) {
      const meta = running.get(item.id);
      if (!meta || !isUploadStalled(meta.lastProgressAt, now)) continue;
      meta.lastProgressAt = now;
      meta.controller.abort();
    }

    const nextRetry = Math.min(
      ...waitingItems.filter((item) => (item.nextAttemptAt ?? 0) > now).map((item) => item.nextAttemptAt!),
    );
    if (Number.isFinite(nextRetry)) scheduleQueueRetry(nextRetry - now);

    if (pendingItems.length > 0 && !isOnline()) {
      // Continues when the network is back (see resumeAfterNetworkReturns).
      for (const item of pendingItems) updateQueueItem(item.id, { waitReason: "network" });
      isProcessing = false;
      return;
    }

    // Never start uploads onto an unknown index. Items stay `pending`; the
    // bootstrap retry loop calls processQueue() as soon as discovery is ready.
    if (pendingItems.length > 0 && (!isIndexReady() || !bootstrapComplete)) {
      isProcessing = false;
      return;
    }

    await invoke("log_vault_state", {
      state: `PROCESS_QUEUE: pending=${pendingItems.length} uploading=${uploadingItems.length} total=${uploadQueue.length}`
    }).catch(() => {});

    // If nothing is uploading or pending, ensure any pending index save is flushed immediately!
    if (uploadingItems.length === 0 && waitingItems.length === 0 && activeSavingChannelId) {
      scheduleUploadIndexSave(activeSavingChannelId, true);
    }

    if (openSlots(uploadQueue) <= 0 || pendingItems.length === 0) {
      isProcessing = false;
      if (pendingItems.length > 0) {
        scheduleQueueRetry(3000);
      }
      return;
    }

    await invoke("log_vault_state", { state: "PROCESS_QUEUE: Fetching channelId from vault..." }).catch(() => {});
    let channelId: string | null = null;
    try {
      const { phoneNumber } = useAuthStore.getState();
      if (phoneNumber) {
        channelId = await getSecret(channelIdKey(phoneNumber));
      }
      if (!channelId) {
        channelId = await getSecret(VAULT_KEY_CHANNEL_ID);
      }
      await invoke("log_vault_state", { state: `PROCESS_QUEUE: Fetched channelId = ${channelId}` }).catch(() => {});
    } catch (err: any) {
      await invoke("log_vault_state", {
        state: `PROCESS_QUEUE_VAULT_ERR: ${err?.message || JSON.stringify(err)}`
      }).catch(() => {});
      isProcessing = false;
      scheduleQueueRetry();
      return;
    }

    if (!channelId) {
      toast.error(i18n.t("messages:upload.channelNotConfigured"));
      await invoke("log_vault_state", { state: "PROCESS_QUEUE: channelId is empty/null" }).catch(() => {});
      isProcessing = false;
      return;
    }

    const activeChannelId: string = channelId;

    // A saved upload belongs to the account it was queued for. It never goes to another one.
    const foreign = pendingItems.filter((item) => item.channelId && item.channelId !== activeChannelId);
    for (const item of foreign) cancelUploadItem(item.id);

    const itemsToStart = pendingItems
      .filter((item) => !foreign.includes(item))
      .slice(0, Math.max(0, openSlots(useFileStore.getState().uploadQueue)));

    await invoke("log_vault_state", {
      state: `PROCESS_QUEUE: Starting ${itemsToStart.length} uploads`
    }).catch(() => {});

    // Immediately set status to uploading to prevent double processing in concurrent processQueue calls
    for (const item of itemsToStart) {
      updateQueueItem(item.id, {
        status: "uploading",
        progress: item.uploadedBytes ? item.progress : 0,
        error: undefined,
        waitReason: undefined,
        nextAttemptAt: undefined,
        channelId: activeChannelId,
      });
    }

    isProcessing = false; // Allow other calls to trigger if needed

    // Start each upload process asynchronously
    for (const item of itemsToStart) {
      // Run the upload task
      void (async () => {
        const controller = new AbortController();
        running.set(item.id, { controller, lastProgressAt: Date.now() });
        const sourcePath = sourcePathOf(item);
        let keepSource = false;
        try {
          let fileSource: string | File;

          if (item.file && typeof item.file === "object" && "path" in item.file && item.file.path) {
            fileSource = item.file.path;
          } else if (item.file instanceof File) {
            fileSource = item.file;
          } else if (item.file && "data" in item.file && item.file.data) {
            // Convert byte array to HTML File object
            fileSource = new File([item.file.data as BlobPart], item.name, { type: (item.file as any).type });
          } else {
            throw new Error("No valid file reference or path found.");
          }

          const destinationFolder = normalizeFolderPath(item.folderPath);

          // Android can report a wrong or missing size for a picked file, so ask the file itself.
          let fileSize = item.size;
          if (sourcePath && isContentUri(sourcePath)) {
            fileSize = await prepareSource(sourcePath);
            if (fileSize !== item.size) updateQueueItem(item.id, { size: fileSize });
          }

          // Ensure Telegram client is connected before starting the upload
          const client = getClient();
          if (!client.connected) {
            await invoke("log_vault_state", {
              state: `UPLOAD_RECONNECT: Client disconnected for item "${item.name}". Reconnecting...`
            }).catch(() => {});
            let connectTimer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                client.connect(),
                new Promise<never>((_, reject) => {
                  connectTimer = setTimeout(
                    () => reject(new Error("Telegram connect timed out")),
                    30_000,
                  );
                  controller.signal.addEventListener(
                    "abort",
                    () => reject(new DOMException("Upload stopped", "AbortError")),
                    { once: true },
                  );
                }),
              ]);
            } finally {
              if (connectTimer) clearTimeout(connectTimer);
            }
          }

          // --- Phase 1: Upload file bytes to Telegram ---
          // Throttle progress updates to ~120ms intervals to avoid
          // flooding the React render cycle on every 512KB chunk.
          // A rolling 3-second window gives a stable speed readout.
          const PROGRESS_THROTTLE_MS = 120;
          const SPEED_WINDOW_MS = 3000;

          let lastDispatchAt = 0;
          // Ring buffer: [timestampMs, bytesAtThatPoint]
          const speedSamples: Array<[number, number]> = [];

          // Resolve MIME early so thumbnail generation knows whether this is a
          // renderable image or browser-playable video.
          const rawMime =
            item.file instanceof File
              ? item.file.type
              : (item.file as any)?.type ?? "";
          const mimeType = rawMime && rawMime !== "application/octet-stream"
            ? rawMime
            : getMimeFromExtension(item.name);

          // Upload new files directly (account vault keys sync via metadata
          // for seamless backward decryption of legacy E2EE files without
          // disabling thumbnails or Telegram media streaming on new uploads).
          const shouldEncrypt = false;
          const encryptionKey: CryptoKey | null = null;
          const encryptionSaltB64: string | null = null;

          // Only pay a pre-upload disk read when an active drive file actually
          // shares the exact byte size & encryption state; otherwise stream SHA-256
          // in a single pass during upload (0ms pre-flight overhead).
          const candidateFiles = useFileStore.getState().files;
          const preHash = hasUploadDuplicateSizeCandidate(
            candidateFiles,
            fileSize,
            shouldEncrypt
          )
            ? await computeUploadSourceSha256(fileSource, fileSize)
            : null;
          let message: any = null;
          let resolvedHash: string | null = preHash;
          let uploadedSegments = undefined;
          let uploadedEnc = undefined;
          let clonedZeroByte = false;

          if (preHash) {
            const match = findUploadDuplicateMatch(
              useFileStore.getState().files,
              destinationFolder,
              item.name,
              fileSize,
              preHash,
              shouldEncrypt
            );

            if (match?.kind === "exact_in_folder") {
              updateQueueItem(item.id, { status: "done", progress: 100 });
              toast.info(
                i18n.t("messages:upload.duplicateSkipped", {
                  name: item.name,
                  defaultValue: `"${item.name}" already exists in this folder with identical content.`,
                })
              );
              return;
            }

            if (match?.kind === "cloneable") {
              try {
                const cloned = await cloneTelegramFileMessages(
                  activeChannelId,
                  match.existing,
                  destinationFolder,
                  item.name
                );
                message = cloned.message;
                uploadedSegments = cloned.segments;
                uploadedEnc = shouldEncrypt && match.existing.enc
                  ? { ...match.existing.enc }
                  : undefined;
                clonedZeroByte = true;
              } catch (cloneErr) {
                logger.warn(
                  `[uploadManager] Clone failed for ${item.name}, falling back to upload:`,
                  cloneErr
                );
              }
            }
          }

          // Do not upload plaintext image/video thumbnails when E2EE mode is active.
          let thumbBytes: Uint8Array | null = null;
          if (!shouldEncrypt && !clonedZeroByte) {
            thumbBytes =
              fileSource instanceof File
                ? await generateUploadThumbnail(fileSource, item.name, mimeType).catch(() => null)
                : await nativeThumbnail(fileSource, mimeType);
          }

          if (!clonedZeroByte) {
            const sourceKey =
              fileSource instanceof File
                ? fileSource.lastModified
                : typeof fileSource === "string"
                ? fileSource
                : "";
            const checkpointKey = buildUploadCheckpointKey({
              channelId: activeChannelId,
              folderPath: destinationFolder,
              name: item.name,
              size: fileSize,
              sourceKey,
            });
            running.set(item.id, { controller, checkpointKey, lastProgressAt: Date.now() });
            const wantHashInUpload =
              !preHash && fileSize <= MANUAL_UPLOAD_HASH_CAP_BYTES;

            const uploadResult = await uploadFileToTelegram(
              activeChannelId,
              item.name,
              fileSize,
              fileSource,
              destinationFolder,
              (uploaded, total) => {
                const now = Date.now();

                // Record sample
                speedSamples.push([now, uploaded]);
                // Prune samples older than the rolling window
                const cutoff = now - SPEED_WINDOW_MS;
                while (speedSamples.length > 1 && speedSamples[0][0] < cutoff) {
                  speedSamples.shift();
                }

                // Compute rolling speed (bytes/s)
                let speed: number | undefined;
                let eta: number | undefined;
                if (speedSamples.length >= 2) {
                  const oldest = speedSamples[0];
                  const dt = (now - oldest[0]) / 1000; // seconds
                  if (dt > 0) {
                    speed = (uploaded - oldest[1]) / dt;
                    const remaining = total - uploaded;
                    eta = speed > 0 ? Math.round(remaining / speed) : undefined;
                  }
                }

                // Throttle state dispatch
                if (now - lastDispatchAt >= PROGRESS_THROTTLE_MS || uploaded >= total) {
                  lastDispatchAt = now;
                  const meta = running.get(item.id);
                  if (meta) meta.lastProgressAt = now;
                  const pct = Math.round((uploaded / total) * 100);
                  updateQueueItem(item.id, {
                    progress: Math.min(pct, 95),
                    uploadedBytes: uploaded,
                    speed,
                    eta,
                    error: undefined,
                    // Bytes are moving again, so the next failure starts with a short wait.
                    retries: 0,
                  });
                }
              },
              (retryEvent) => {
                const sec = retryEvent.floodSeconds ?? Math.ceil(retryEvent.waitMs / 1000);
                updateQueueItem(item.id, {
                  error: retryEvent.floodSeconds
                    ? `Telegram rate limit: pausing for ${sec}s...`
                    : `Network retry ${retryEvent.attempt}/${retryEvent.maxAttempts} in ${sec}s...`,
                });
              },
              wantHashInUpload,
              thumbBytes,
              {
                checkpointKey,
                allowMultiSegment: true,
                encryptionKey,
                encryptionSaltB64,
                anonymizedFileName: shouldEncrypt ? `${item.id}.tde` : undefined,
                signal: controller.signal,
              }
            );

            if (isHashedUploadResult(uploadResult)) {
              message = uploadResult.message;
              resolvedHash = resolvedHash || uploadResult.hash;
              uploadedSegments = uploadResult.segments;
              uploadedEnc = uploadResult.enc;
            } else {
              message = uploadResult;
            }
          }

          if (thumbBytes && thumbBytes.length > 0 && message?.id) {
            void seedThumbnailCache(activeChannelId, Number(message.id), thumbBytes).catch(() => {});
          }

          const newFile: TeleFile = {
            id: item.id,
            name: item.name,
            size: fileSize,
            mime: mimeType,
            folderPath: destinationFolder,
            messageId: message.id,
            channelId: activeChannelId,
            uploadedAt: Date.now(),
            ...(resolvedHash ? { hash: resolvedHash } : {}),
            ...(uploadedSegments ? { segments: uploadedSegments } : {}),
            ...(uploadedEnc ? { enc: uploadedEnc } : {}),
            starred: false,
            trashed: false,
          };

          // --- Phase 2: Save metadata to store and schedule coalesced index persistence ---
          // The bytes are already on Telegram at this point. Never leave the
          // queue item stuck in "uploading" if the local metadata commit fails;
          // a retry would upload the same bytes again.
          let optimisticFiles: TeleFile[] = [];
          try {
            optimisticFiles = await commitUploadedFileToStore(activeChannelId, newFile);
          } catch (indexErr: any) {
            logger.error(`Store commit error for ${item.name}:`, indexErr);
            await invoke("log_vault_state", {
              state: `UPLOAD_STORE_COMMIT_ERR name=${item.name} err=${indexErr?.message ?? indexErr}`,
            }).catch(() => {});
            const current = useFileStore.getState().files;
            const visible = current.some((f) => Number(f.messageId) === Number(message.id));
            if (!visible) {
              try {
                const { healedFiles } = reconstructMissingFolders(
                  [...current, newFile],
                  activeChannelId,
                );
                useFileStore.getState().setFiles(healedFiles);
                scheduleUploadIndexSave(activeChannelId, true);
                optimisticFiles = healedFiles;
              } catch (fallbackErr) {
                logger.error(`Store fallback error for ${item.name}:`, fallbackErr);
              }
            } else {
              optimisticFiles = current;
            }
          }

          updateQueueItem(item.id, { status: "done", progress: 100 });
          toast.success(i18n.t("messages:upload.success", { name: item.name }));

          await invoke("log_vault_state", {
            state: `UPLOAD_INDEX_OK name=${item.name} files=${optimisticFiles.length}`,
          }).catch(() => {});
          logEvent({
            type: "file.uploaded",
            payload: { name: item.name, size: Number(newFile.size) || 0 },
          });
        } catch (err: any) {
          const checkpointKey = running.get(item.id)?.checkpointKey;
          const outcome = settleStoppedUpload(item, err);
          if (outcome === "gone") {
            if (checkpointKey) clearUploadCheckpoint(checkpointKey);
            return;
          }
          keepSource = true;
          if (outcome === "waiting") return;
          logger.error(`Upload error for ${item.name}:`, err);
          await invoke("log_vault_state", {
            state: `UPLOAD_ERR: ${item.name} size=${item.size} err=${err?.message || JSON.stringify(err)}\nStack: ${err?.stack || "no_stack"}`
          }).catch(() => {});
          updateQueueItem(item.id, {
            status: "error",
            error: err.message || i18n.t("messages:upload.failedFallback"),
          });
          toast.error(i18n.t("messages:upload.failed", { name: item.name, message: err.message || i18n.t("messages:common.unknownError") }));
        } finally {
          running.delete(item.id);
          cancelled.delete(item.id);
          void closeSource(sourcePath, !keepSource);
          // Re-trigger processQueue to pull the next pending items
          void processQueue();
        }
      })();
    }
  } catch (error) {
    logger.error("Failed inside processQueue:", error);
  } finally {
    isProcessing = false;
    if (processAgain) {
      processAgain = false;
      queueMicrotask(() => {
        void processQueue();
      });
    }
  }
}

// ─── Index saving ──────────────────────────────────────────────────────────
// Index writes from uploads now go through the shared IndexQueue (see
// enqueueSave above). That queue coalesces concurrent uploads and interleaves
// them with user-driven actions (rename, star, move, etc.) into a single
// Telegram edit, so we no longer maintain a separate pendingIndexFiles /
// flushIndexQueue / scheduleIndexFlush pipeline here.

/**
 * Reset a failed upload item back to `pending` and kick the queue.
 * Keeps the original File/path reference so no re-picking is required.
 */
export function retryUploadItem(itemId: string): boolean {
  const { uploadQueue, updateQueueItem } = useFileStore.getState();
  const item = uploadQueue.find((entry) => entry.id === itemId);
  if (!item || item.status !== "error") return false;

  updateQueueItem(itemId, {
    status: "pending",
    progress: 0,
    error: undefined,
    speed: undefined,
    eta: undefined,
    uploadedBytes: 0,
    waitReason: undefined,
    nextAttemptAt: undefined,
    retries: 0,
  });
  setTimeout(() => {
    void processQueue();
  }, 50);
  return true;
}

type UploadQueueInput =
  | File
  | { name: string; size: number; path: string; type: string; relativePath?: string };

export type UploadQueueEntry =
  | UploadQueueInput
  | { file: File; relativePath?: string };

function isWrappedUploadEntry(
  entry: UploadQueueEntry
): entry is { file: File; relativePath?: string } {
  return (
    typeof entry === "object" &&
    entry !== null &&
    "file" in entry &&
    entry.file instanceof File
  );
}

/**
 * Ensures empty dropped subfolders (which contain 0 files and therefore would
 * not otherwise trigger `reconstructMissingFolders`) are created in the drive.
 */
export async function ensureDroppedEmptyFolders(
  emptyRelativeFolderPaths: string[],
  baseFolderOverride?: string
): Promise<void> {
  if (!emptyRelativeFolderPaths || emptyRelativeFolderPaths.length === 0) return;
  const { phoneNumber } = useAuthStore.getState();
  let channelId: string | null = null;
  if (phoneNumber) {
    channelId = await getSecret(channelIdKey(phoneNumber)).catch(() => null);
  }
  if (!channelId) {
    channelId = await getSecret(VAULT_KEY_CHANNEL_ID).catch(() => null);
  }
  if (!channelId) return;

  const baseFolder = normalizeFolderPath(
    baseFolderOverride ?? useFileStore.getState().currentFolder
  );

  await new Promise<void>((resolve) => {
    uploadCommitChain = uploadCommitChain
      .catch(() => {})
      .then(async () => {
        const currentFiles = useFileStore.getState().files;
        let nextFiles = [...currentFiles];
        let mutated = false;

        for (const relFolder of emptyRelativeFolderPaths) {
          const fullTarget = joinVirtualFolderPath(baseFolder, relFolder);
          if (fullTarget === "/") continue;
          const segments = fullTarget.split("/").filter(Boolean);
          let curParent = "/";
          for (const seg of segments) {
            const candidateFull = curParent === "/" ? `/${seg}` : `${curParent}/${seg}`;
            if (findFoldersByPath(nextFiles, candidateFull).length === 0) {
              nextFiles.push({
                id: folderIdForPath(candidateFull),
                name: seg,
                size: 0,
                mime: "inode/directory",
                folderPath: curParent,
                messageId: 0,
                channelId,
                uploadedAt: Date.now(),
                starred: false,
                trashed: false,
              });
              mutated = true;
            }
            curParent = candidateFull;
          }
        }

        if (mutated) {
          useFileStore.getState().setFiles(nextFiles);
          scheduleUploadIndexSave(channelId);
        }
        resolve();
      });
  });
}

/**
 * Enqueues a list of files and starts the upload processing queue.
 * Preserves relative folder hierarchies from `webkitRelativePath` (folder
 * picker) or `relativePath` (recursive drag-and-drop).
 */
export function addFilesToUploadQueue(
  files: UploadQueueEntry[],
  baseFolderOverride?: string
) {
  const { addToQueue, currentFolder } = useFileStore.getState();
  const baseFolder = normalizeFolderPath(baseFolderOverride ?? currentFolder);
  let addedCount = 0;

  files.forEach((entry) => {
    const rawFile: UploadQueueInput = isWrappedUploadEntry(entry)
      ? entry.file
      : entry;
    const explicitRel = "relativePath" in entry ? entry.relativePath : undefined;
    const webkitRel =
      rawFile instanceof File
        ? (rawFile as File & { webkitRelativePath?: string }).webkitRelativePath
        : undefined;
    const destinationFolder = resolveRelativeUploadFolder(
      baseFolder,
      explicitRel || webkitRel
    );

    if (rawFile.size === 0) {
      toast.error(i18n.t("messages:upload.emptyFile", { name: rawFile.name }), {
        duration: 4000,
      });
      return;
    }

    const uploadItem: UploadItem = {
      id: Math.random().toString(36).substring(2, 11),
      name: rawFile.name,
      size: rawFile.size,
      progress: 0,
      status: "pending",
      file: rawFile,
      folderPath: destinationFolder,
      addedAt: Date.now(),
      ...(pausedBy ? { waitReason: "paused" as const } : {}),
    };
    const key = sourceKeyOf(uploadItem);
    const isQueued = useFileStore.getState().uploadQueue.some(
      (entry) =>
        (entry.status === "pending" || entry.status === "uploading") &&
        entry.name === uploadItem.name &&
        entry.size === uploadItem.size &&
        entry.folderPath === uploadItem.folderPath &&
        sourceKeyOf(entry) === key,
    );
    if (isQueued) {
      toast.info(i18n.t("messages:upload.alreadyQueued", { name: rawFile.name }));
      return;
    }
    addToQueue(uploadItem);
    addedCount++;
  });

  // Trigger processor shortly after if we actually added items
  if (addedCount > 0) {
    setTimeout(() => {
      void processQueue();
    }, 50);
  }
}
