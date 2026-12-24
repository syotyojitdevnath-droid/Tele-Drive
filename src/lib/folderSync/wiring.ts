/**
 * Connects Folder Sync to the app's real services: the folder readers, the Telegram upload function,
 * the regular store commit, the index queue, the manifest store and the vault-backed channel id.
 * Modules that need these services import this file; tests use the injectable factories instead.
 */
import { DEFAULT_EXCLUDES } from "@/lib/backup/sourceFolders";
import { walkSourceFolders } from "@/lib/backup/walker";
import { appendManifestEntry, guessMimeFromName, loadManifest, saveManifest } from "@/lib/backup/manifest";
import { seedThumbnailCache } from "@/lib/files/thumbnails";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { enqueueSave } from "@/lib/storage/indexQueue";
import { findFoldersByPath, reconstructMissingFolders } from "@/lib/storage/metadataStore";
import { getDeletedMessageIds } from "@/lib/storage/tombstones";
import { currentChannelId } from "@/lib/telegram/currentChannel";
import { isIndexReady } from "@/lib/telegram/indexReadiness";
import { isHashedUploadResult, uploadFileToTelegram } from "@/lib/telegram/uploader";
import { parseFloodWaitSeconds } from "@/lib/telegram/rateLimit";
import {
  cloneTelegramFileMessages,
  computeUploadSourceSha256,
  findUploadDuplicateMatch,
  hasUploadDuplicateSizeCandidate,
  MANUAL_UPLOAD_HASH_CAP_BYTES,
} from "@/lib/upload/dedupeCheck";
import { commitUploadedFileToStore, withUploadSlot } from "@/lib/upload/uploadManager";
import { closeSource, nativeThumbnail, prepareSource } from "@/lib/upload/uploadSource";
import { useFileStore } from "@/stores/fileStore";
import { moveInCatalog } from "@/lib/folderSync/catalogMoves";
import { FloodWaitError, type LocalScanner } from "@/lib/folderSync/engine";
import {
  createAndroidScanner,
  createLocalScanner,
  isSupportedSource,
  TRANSIENT_EXCLUDES,
} from "@/lib/folderSync/localTree";
import { createTelegramSyncAdapter, type TelegramSyncDeps } from "@/lib/folderSync/telegramAdapter";
import { createSyncRunner, type SyncRunner } from "@/lib/folderSync/runner";
import { useFolderSyncStore } from "@/lib/folderSync/store";

/** The progress bar needs no more than a few updates a second. */
const PROGRESS_EVERY_MS = 250;
let lastProgressAt = 0;

const driveFiles = () => useFileStore.getState().files;

/** Telegram's wait applies to the whole account, so the engine must see it as such. */
async function withFloodWait<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const seconds = parseFloodWaitSeconds(err);
    if (seconds !== null) throw new FloodWaitError(seconds);
    throw err;
  }
}

const uploadFile: TelegramSyncDeps["uploadFile"] = (input) =>
  withUploadSlot(async () => {
    try {
      const size = await prepareSource(input.absPath);
      if (size !== input.size) throw new Error("The file changed after the folder was read");
      const raw: unknown = await withFloodWait(() =>
        uploadFileToTelegram(
          input.channelId,
          input.fileName,
          input.size,
          input.absPath,
          input.folderPath,
          (sent, total) => input.onProgress(sent, total),
          undefined,
          !input.hash && input.size <= MANUAL_UPLOAD_HASH_CAP_BYTES,
          input.thumbnail,
          { checkpointKey: input.checkpointKey, allowMultiSegment: true, signal: input.signal },
        ),
      );
      const wrapped = isHashedUploadResult(raw) ? raw : null;
      const messageId = Number(((wrapped ? wrapped.message : raw) as { id?: unknown } | null)?.id);
      if (input.thumbnail && messageId > 0) {
        void seedThumbnailCache(input.channelId, messageId, input.thumbnail).catch(() => {});
      }
      return { messageId, hash: wrapped?.hash ?? input.hash ?? null, segments: wrapped?.segments };
    } finally {
      // Only the open file is closed. The permission belongs to the paired folder.
      void closeSource(input.absPath, false);
    }
  }, input.signal);

export const folderSyncAdapter = createTelegramSyncAdapter({
  loadManifest,
  saveManifest,
  appendManifestEntry,
  uploadFile,
  // The pass saves the catalog itself, once for several files (see confirmCatalog).
  commitFile: (channelId, file) => commitUploadedFileToStore(channelId, file, { save: false }),
  async moveFiles(channelId, moves) {
    const files = driveFiles();
    const next = moveInCatalog(files, channelId, moves);
    if (next !== files) useFileStore.getState().setFiles(reconstructMissingFolders(next, channelId).healedFiles);
    await enqueueSave(channelId, driveFiles());
  },
  makeThumbnail: nativeThumbnail,
  hashFile: computeUploadSourceSha256,
  duplicates: {
    mayExist: (size) => hasUploadDuplicateSizeCandidate(driveFiles(), size, false),
    find: ({ folderPath, fileName, size, hash }) =>
      findUploadDuplicateMatch(driveFiles(), folderPath, fileName, size, hash, false),
    async copy(existing, folderPath, fileName) {
      const { message, segments } = await withFloodWait(() =>
        cloneTelegramFileMessages(existing.channelId, existing, folderPath, fileName),
      );
      return { messageId: Number(message?.id), segments };
    },
  },
  isDeleted: (channelId, messageId) => getDeletedMessageIds(channelId).has(messageId),
  listFiles: driveFiles,
  saveIndex: (channelId, files) => enqueueSave(channelId, files),
  guessMime: guessMimeFromName,
  now: () => Date.now(),
  onProgress: ({ pairId, fileName, sent, total }) => {
    const now = Date.now();
    if (sent < total && now - lastProgressAt < PROGRESS_EVERY_MS) return;
    lastProgressAt = now;
    useFolderSyncStore.getState().patchRuntime(pairId, { current: { fileName, sent, total } });
  },
});

const localScanner = createLocalScanner(walkSourceFolders, [...DEFAULT_EXCLUDES, ...TRANSIENT_EXCLUDES]);
const androidScanner = createAndroidScanner((uri, watch) => androidBridge.listFolder(uri, watch));
const scanner: LocalScanner = {
  scan: (pair) => (hasAndroidBridge() ? androidScanner : localScanner).scan(pair),
};

/** Follow-up runs, for example when a file is stable or a retry is due. One per pair. */
const followUps = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();

function scheduleNext(pairId: string, delayMs: number): void {
  clearTimeout(followUps.get(pairId)?.timer);
  const timer = setTimeout(() => {
    followUps.delete(pairId);
    void folderSyncRunner.runPair(pairId, "periodic");
  }, delayMs);
  followUps.set(pairId, { at: Date.now() + delayMs, timer });
}

/** Milliseconds until the next follow-up run, or null when none is planned. */
export function nextFollowUpIn(): number | null {
  const times = [...followUps.values()].map(({ at }) => at);
  return times.length > 0 ? Math.max(0, Math.min(...times) - Date.now()) : null;
}

export function cancelFollowUps(): void {
  for (const { timer } of followUps.values()) clearTimeout(timer);
  followUps.clear();
}

export const folderSyncRunner: SyncRunner = createSyncRunner({
  store: useFolderSyncStore,
  scanner,
  adapter: folderSyncAdapter,
  currentChannelId,
  isOnline: () => typeof navigator === "undefined" || navigator.onLine !== false,
  catalogReady: () => isIndexReady() && useFileStore.getState().bootstrapComplete,
  now: () => Date.now(),
  isSourceSupported: (uri) => isSupportedSource(uri, hasAndroidBridge()),
  destinationExists: (_channelId, folderPath) =>
    folderPath === "/" || findFoldersByPath(driveFiles(), folderPath).some((folder) => !folder.trashed),
  scheduleNext,
});
