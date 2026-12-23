/**
 * Adapter between the Folder Sync engine and TeleDrive's existing Telegram primitives.
 *
 * It owns no Telegram session and no second uploader. Bytes go through the same upload function the
 * app already uses, catalog changes go through the regular store commit and index queue, and the
 * local manifest (the durable mapping from phone files to Telegram messages) uses the existing
 * manifest journal. Every dependency is injected so the rules can be tested without Telegram.
 *
 * A manifest entry is written as soon as its Telegram message exists, marked `catalogPending`. The
 * mark is cleared only after the catalog that lists the message is saved. A pending entry is not
 * "done": the next pass queues it again and adopts the existing message instead of uploading it.
 */
import type { BackupManifestV2, ManifestEntryV2, ManifestVersion } from "@/lib/backup/manifest";
import type { TeleFile, TeleFileSegment } from "@/lib/types";
import type { DuplicateMatch } from "@/lib/upload/dedupeCheck";
import type { CatalogMove } from "@/lib/folderSync/catalogMoves";
import { FloodWaitError, type MoveRecord, type SyncUploader } from "@/lib/folderSync/engine";
import { remoteFolderFor } from "@/lib/folderSync/paths";
import { fingerprintOf, type FolderPair, type ManifestEntry, type SyncJob } from "@/lib/folderSync/types";

export const FOLDER_SYNC_MANIFEST_PREFIX = "folder-sync-";
/** One drive entry must fit into one Telegram message of the index, so the list has an end. */
const MAX_REPLACED_IDS = 200;

export function manifestKeyFor(pairId: string): string {
  return `${FOLDER_SYNC_MANIFEST_PREFIX}${pairId}`;
}

/** Keys are stored with "/" separators so the same file maps to the same key on every platform. */
export function toPosixPath(path: string): string {
  return path.replace(/\\/g, "/");
}

/** What one successful Telegram upload returns, already unwrapped from the upload function's result. */
export interface UploadOutcome {
  messageId: number;
  hash?: string | null;
  segments?: TeleFileSegment[];
}

export interface TelegramSyncDeps {
  loadManifest(key: string): Promise<BackupManifestV2>;
  saveManifest(key: string, manifest: BackupManifestV2): Promise<number>;
  appendManifestEntry(key: string, generation: number, absPath: string, entry: ManifestEntryV2): Promise<void>;
  /** Uploads one file. Must throw FloodWaitError (from the engine) for FLOOD_WAIT. */
  uploadFile(input: {
    channelId: string;
    fileName: string;
    size: number;
    absPath: string;
    folderPath: string;
    checkpointKey: string;
    thumbnail: Uint8Array | null;
    /** SHA-256 when it is already known. */
    hash?: string;
    signal?: AbortSignal;
    onProgress(sent: number, total: number): void;
  }): Promise<UploadOutcome>;
  /**
   * Regular store commit: updates the in-memory file list and schedules the index save. An entry with
   * the same id is replaced.
   */
  commitFile(channelId: string, file: TeleFile): Promise<TeleFile[]>;
  /** Renames or moves entries in the drive and saves it. Resolves when the change is persisted. */
  moveFiles?(channelId: string, moves: CatalogMove[]): Promise<void>;
  /** Small preview picture for a photo or video, or null. */
  makeThumbnail?(absPath: string, mime: string): Promise<Uint8Array | null>;
  /** SHA-256 of a local file, or null when it cannot be computed. */
  hashFile?(absPath: string, size: number): Promise<string | null>;
  /** The duplicate rules of manual uploads, so that content the drive already has is not sent again. */
  duplicates?: {
    mayExist(size: number): boolean;
    find(file: { fileName: string; folderPath: string; size: number; hash: string }): DuplicateMatch | null;
    /** Makes an independent copy inside Telegram, without sending the bytes. */
    copy(existing: TeleFile, folderPath: string, fileName: string): Promise<UploadOutcome>;
  };
  /** The user deleted this message for good, so it is not kept as an earlier version. */
  isDeleted?(channelId: string, messageId: number): boolean;
  listFiles(): TeleFile[];
  /** Saves the catalog and resolves only when it is persisted. */
  saveIndex(channelId: string, files: TeleFile[]): Promise<void>;
  guessMime(fileName: string): string;
  now(): number;
  onProgress?(info: { pairId: string; fileName: string; sent: number; total: number }): void;
}

/** Local state of one pair's manifest. `base` is the manifest object; entries are keyed by posix path. */
export interface PairManifest {
  key: string;
  base: BackupManifestV2;
  /** True when `base` has changes that are not yet saved as a compacted manifest. */
  dirty: boolean;
}

/**
 * Key of a file in its pair's manifest. It is built from the path inside the folder, because Android
 * hands out a new document address when a file is renamed.
 */
export function entryKeyFor(pair: Pick<FolderPair, "sourceUri">, relPath: string): string {
  return `${rootOf(pair.sourceUri)}/${relPath}`;
}

function baseName(relPath: string): string {
  return relPath.split("/").pop() || relPath;
}

/** Keeps the previous upload of a changed file. Old versions are never deleted from Telegram. */
export function keptVersions(prior: ManifestEntryV2): ManifestVersion[] {
  const previous: ManifestVersion = {
    messageId: prior.messageId,
    size: prior.size,
    uploadedAt: prior.uploadedAt,
    ...(prior.hash ? { hash: prior.hash } : {}),
    ...(prior.segments ? { segments: prior.segments } : {}),
  };
  const older = (prior.versions ?? []).filter((v) => v.messageId !== prior.messageId);
  return [previous, ...older];
}

function rootOf(sourceUri: string): string {
  return toPosixPath(sourceUri).replace(/\/+$/, "");
}

export function createTelegramSyncAdapter(deps: TelegramSyncDeps) {
  return {
    async openPair(pair: FolderPair): Promise<PairManifest> {
      const key = manifestKeyFor(pair.id);
      const base = await deps.loadManifest(key);
      return { key, base, dirty: false };
    },

    /**
     * The pair's confirmed files, relative to the phone folder, in the shape the engine diffs against.
     * Entries whose catalog save was never confirmed are left out, so they are queued and adopted again.
     */
    snapshot(state: PairManifest, pair: FolderPair): ManifestEntry[] {
      const root = rootOf(pair.sourceUri);
      const out: ManifestEntry[] = [];
      for (const [key, entry] of Object.entries(state.base.entries)) {
        if (entry.catalogPending) continue;
        if (!key.startsWith(root + "/")) continue;
        out.push({
          relPath: key.slice(root.length + 1),
          size: entry.size,
          mtimeMs: entry.mtimeMs,
          fingerprint: fingerprintOf(entry),
          absPath: key,
        });
      }
      return out;
    },

    uploader(state: PairManifest, pair: FolderPair): SyncUploader {
      const channelId = pair.targetChannelId;
      /** Message ids this pass recorded in the catalog and that no catalog save has confirmed yet. */
      const recorded = new Set<number>();

      /** A failed copy is not an error: the bytes are sent instead. */
      const copyInTelegram = async (existing: TeleFile, folderPath: string, fileName: string) => {
        try {
          return (await deps.duplicates?.copy(existing, folderPath, fileName)) ?? null;
        } catch (err) {
          if (err instanceof FloodWaitError) throw err;
          return null;
        }
      };

      const inCatalog = (messageId: number | undefined) =>
        messageId === undefined
          ? undefined
          : deps.listFiles().find((f) => f.channelId === channelId && Number(f.messageId) === messageId);

      const ensureCatalogRecord = async (entry: ManifestEntryV2, fileName: string, folderPath: string) => {
        if (inCatalog(entry.messageId)) return;
        // A changed file stays one item in TeleDrive: same place, name and star, with the new content.
        const previous = inCatalog(entry.versions?.[0]?.messageId);
        const kept = previous && !previous.trashed ? previous : undefined;
        // A version that is still an entry of its own, for example in the trash, is not replaced.
        const replaced = (entry.versions ?? [])
          .filter((v) => (kept && v.messageId === Number(kept.messageId)) || !inCatalog(v.messageId))
          .flatMap((v) => [...new Set([v.messageId, ...(v.segments ?? []).map((s) => s.messageId)])]);
        await deps.commitFile(channelId, {
          id: kept?.id ?? `folder-sync-${channelId}-${entry.messageId}`,
          name: kept?.name ?? fileName,
          size: entry.size,
          mime: deps.guessMime(fileName),
          folderPath: kept?.folderPath ?? folderPath,
          messageId: entry.messageId,
          channelId,
          uploadedAt: deps.now(),
          ...(entry.hash ? { hash: entry.hash } : {}),
          ...(entry.segments ? { segments: entry.segments } : {}),
          ...(replaced.length > 0 ? { replacedMessageIds: replaced.slice(0, MAX_REPLACED_IDS) } : {}),
          starred: kept?.starred ?? false,
          ...(kept?.archived ? { archived: true } : {}),
          trashed: false,
        });
      };

      const record = async (key: string, entry: ManifestEntryV2) => {
        // Durable first: after this line a retry adopts the message instead of uploading it again.
        await deps.appendManifestEntry(state.key, state.base.generation, key, entry);
        state.base.entries[key] = entry;
        state.dirty = true;
      };

      /** Hashing reads the whole file, so it is done only when the result can save an upload. */
      const hashIfUseful = async (job: SyncJob, absPath: string, prior: ManifestEntryV2 | undefined) => {
        const mayBeUnchanged = Boolean(prior?.hash) && prior?.size === job.size;
        if (!mayBeUnchanged && !deps.duplicates?.mayExist(job.size)) return null;
        return (await deps.hashFile?.(absPath, job.size)) ?? null;
      };

      return {
        async upload(job: SyncJob, target) {
          const { absPath } = job;
          if (!absPath) throw new Error(`Source path missing for ${job.relPath}`);
          const key = entryKeyFor(pair, job.relPath);
          const fileName = baseName(job.relPath);
          const folderPath = target.remoteFolder;
          const prior = state.base.entries[key];

          if (prior && prior.size === job.size && Math.floor(prior.mtimeMs) === Math.floor(job.mtimeMs)) {
            // This exact version already has a Telegram message and a local record (an earlier run stopped
            // before the catalog was saved). Adopt it instead of uploading a second copy.
            await ensureCatalogRecord(prior, fileName, folderPath);
            recorded.add(prior.messageId);
            return;
          }

          const hash = await hashIfUseful(job, absPath, prior);
          if (prior && hash && prior.hash === hash) {
            // Only the time changed, for example after the file was copied back to the phone.
            const entry = { ...prior, mtimeMs: job.mtimeMs };
            await record(key, entry);
            if (entry.catalogPending) {
              await ensureCatalogRecord(entry, fileName, folderPath);
              recorded.add(entry.messageId);
            }
            return;
          }

          const duplicate = hash
            ? deps.duplicates?.find({ fileName, folderPath, size: job.size, hash }) ?? null
            : null;
          const version = { mtimeMs: job.mtimeMs, size: job.size, folderPath, catalogPending: true };
          const kept = prior && !deps.isDeleted?.(channelId, prior.messageId) ? keptVersions(prior) : null;

          if (duplicate?.kind === "exact_in_folder") {
            // The same file is already there, for example after TeleDrive was installed again.
            const { existing } = duplicate;
            const messageId = Number(existing.messageId);
            await record(key, {
              ...version,
              messageId,
              uploadedAt: new Date(existing.uploadedAt || deps.now()).toISOString(),
              ...(existing.hash ? { hash: existing.hash } : {}),
              ...(existing.segments ? { segments: existing.segments } : {}),
              ...(kept ? { versions: kept.filter((v) => v.messageId !== messageId) } : {}),
            });
            recorded.add(messageId);
            return;
          }

          const outcome =
            (duplicate && (await copyInTelegram(duplicate.existing, folderPath, fileName))) ||
            (await deps.uploadFile({
              channelId,
              fileName,
              size: job.size,
              absPath,
              folderPath,
              checkpointKey: `${channelId}|${folderPath}|${fileName}|${job.size}|folder-sync:${pair.id}:${key}:${Math.floor(job.mtimeMs)}`,
              thumbnail: (await deps.makeThumbnail?.(absPath, deps.guessMime(fileName))) ?? null,
              ...(hash ? { hash } : {}),
              signal: target.signal,
              onProgress: (sent, total) => deps.onProgress?.({ pairId: pair.id, fileName, sent, total }),
            }));
          if (!Number.isFinite(outcome.messageId) || outcome.messageId <= 0) {
            throw new Error(`Upload returned no usable message id for ${fileName}`);
          }

          const contentHash = outcome.hash ?? hash;
          const entry: ManifestEntryV2 = {
            ...version,
            messageId: outcome.messageId,
            uploadedAt: new Date(deps.now()).toISOString(),
            ...(contentHash ? { hash: contentHash } : {}),
            ...(outcome.segments ? { segments: outcome.segments } : {}),
            ...(kept ? { versions: kept } : {}),
          };
          await record(key, entry);
          await ensureCatalogRecord(entry, fileName, folderPath);
          recorded.add(entry.messageId);
        },

        /**
         * Saves the catalog. Confirms only when the saved catalog lists every file this pass recorded;
         * otherwise the caller must treat the batch as not uploaded and retry it.
         */
        async confirmCatalog() {
          await deps.saveIndex(channelId, deps.listFiles());
          const saved = new Set(
            deps
              .listFiles()
              .filter((f) => f.channelId === channelId)
              .map((f) => Number(f.messageId)),
          );
          const missing = [...recorded].filter((id) => !saved.has(id));
          if (missing.length > 0) {
            throw new Error(`The saved catalog is missing ${missing.length} uploaded file(s); they will be retried`);
          }
          recorded.clear();
          for (const entry of Object.values(state.base.entries)) {
            if (entry.catalogPending && saved.has(entry.messageId)) {
              delete entry.catalogPending;
              state.dirty = true;
            }
          }
        },

        async applyMoves(_pair: FolderPair, moves: MoveRecord[]) {
          const known = moves
            .map((move) => ({
              ...move,
              fromKey: entryKeyFor(pair, move.from),
              toKey: entryKeyFor(pair, move.to),
              folderPath: remoteFolderFor(pair.targetFolderPath, move.to),
            }))
            .filter((move) => move.fromKey !== move.toKey && state.base.entries[move.fromKey]);
          if (known.length === 0) return;
          // TeleDrive first. If the app stops before the mapping is saved, the next pass sees the same
          // move again and finds the entry already in place.
          await deps.moveFiles?.(
            channelId,
            known.map((move) => {
              const entry = state.base.entries[move.fromKey];
              const currentFolder = remoteFolderFor(pair.targetFolderPath, move.from);
              return {
                messageId: entry.messageId,
                from: { folderPaths: [entry.folderPath, currentFolder], name: baseName(move.from) },
                to: { folderPath: move.folderPath, name: baseName(move.to) },
              };
            }),
          );
          for (const move of known) {
            const entry = state.base.entries[move.fromKey];
            delete state.base.entries[move.fromKey];
            state.base.entries[move.toKey] = { ...entry, folderPath: move.folderPath };
          }
          state.base.generation = await deps.saveManifest(state.key, state.base);
          state.dirty = false;
        },
      };
    },

    /**
     * The user reconnects the pair to another address of the phone folder. Its files get their new keys
     * before the pair changes, and the old keys stay, so stopping in between loses nothing.
     */
    async relink(pair: FolderPair, sourceUri: string): Promise<void> {
      const state = await this.openPair(pair);
      const root = `${rootOf(pair.sourceUri)}/`;
      for (const [key, entry] of Object.entries(state.base.entries)) {
        if (key.startsWith(root)) state.base.entries[entryKeyFor({ sourceUri }, key.slice(root.length))] = entry;
      }
      await deps.saveManifest(state.key, state.base);
    },

    /** Saves a compacted manifest after a pass that changed it. Safe to call when nothing changed. */
    async finish(state: PairManifest): Promise<void> {
      if (!state.dirty) return;
      state.base.generation = await deps.saveManifest(state.key, state.base);
      state.dirty = false;
    },
  };
}

export type TelegramSyncAdapter = ReturnType<typeof createTelegramSyncAdapter>;
