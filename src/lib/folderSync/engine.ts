import { diffLocalTree } from "@/lib/folderSync/diff";
import { remoteFolderFor, sanitizeRelPath } from "@/lib/folderSync/paths";
import { SyncQueue } from "@/lib/folderSync/queue";
import { StabilityTracker } from "@/lib/folderSync/stability";
import {
  fingerprintOf,
  jobKeyOf,
  type FolderPair,
  type LocalEntry,
  type ManifestEntry,
  type ScanResult,
  type SyncJob,
} from "@/lib/folderSync/types";

/** Lists the phone folder. Must never modify or delete anything on the device. */
export interface LocalScanner {
  scan(pair: FolderPair): Promise<ScanResult>;
}

/**
 * Uploads one file version through the existing Telegram upload path.
 *
 * `upload` resolves once the Telegram message exists AND its durable local record (manifest
 * journal + in-memory catalog) is written. It must be idempotent: if the same job is retried after
 * a crash and the record already exists, it must adopt the existing message instead of uploading.
 *
 * `confirmCatalog` resolves once the TeleDrive catalog/index that contains the uploaded items is
 * saved remotely. The engine marks a job `uploaded` only after this succeeds.
 */
export interface SyncUploader {
  upload(
    job: SyncJob,
    target: { remoteFolder: string; isUpdate: boolean; pair: FolderPair; signal?: AbortSignal },
  ): Promise<void>;
  confirmCatalog?(pair: FolderPair): Promise<void>;
  /** Applies local renames in TeleDrive and in the mapping, so a moved file is not uploaded again. */
  applyMoves?(pair: FolderPair, moves: MoveRecord[]): Promise<void>;
}

export interface MoveRecord {
  from: string;
  to: string;
}

/** Thrown by an uploader when Telegram returns FLOOD_WAIT_n. */
export class FloodWaitError extends Error {
  constructor(public readonly seconds: number) {
    super(`FLOOD_WAIT_${seconds}`);
    this.name = "FloodWaitError";
  }
}

export interface PassReport {
  scanned: number;
  skippedInvalidPaths: number;
  added: number;
  changed: number;
  moved: number;
  unchanged: number;
  waitingForStability: number;
  missingLocally: number;
  uploaded: number;
  failed: number;
  stoppedForFloodWait: boolean;
  /** Empty files and online-only documents, which cannot be uploaded. */
  skippedUnusable: number;
  /** Fingerprint of the folder as it was scanned, when the scanner provides one. */
  signature: string | null;
}

export interface PassArgs {
  pair: FolderPair;
  scanner: LocalScanner;
  uploader: SyncUploader;
  queue: SyncQueue;
  /** Confirmed uploads for this pair. Updated in place by the pass. */
  manifest: ManifestEntry[];
  tracker: StabilityTracker;
  now: () => number;
  /** Upper bound on uploads per pass, so one pass cannot monopolize the connection. */
  maxUploadsPerPass?: number;
  /** How many uploaded files are batched into one catalog save. */
  catalogBatchSize?: number;
  /** How long one catalog save may take before this pass tries it again. */
  catalogConfirmTimeoutMs?: number;
  /** Stops the pass, also in the middle of a file. What Telegram already has is not sent again. */
  signal?: AbortSignal;
  /** Checked before each upload. When true, the pass stops after the current file. */
  isCancelled?: () => boolean;
}

/** How long one catalog save may take. An index write is allowed 20s, and a slow link needs another try. */
const CATALOG_CONFIRM_TIMEOUT_MS = 45_000;
/** After a catalog save that is still running, try again soon. This is not a failed upload. */
const CATALOG_RETRY_DELAY_MS = 2_000;

export function retryBackoffMs(attempts: number): number {
  const base = 60_000 * 2 ** Math.max(0, attempts - 1);
  return Math.min(base, 60 * 60_000);
}

/**
 * One reconciliation pass for a single pair. Safe to run repeatedly: unchanged files are never
 * queued again, and a job leaves the queue only after its catalog entry is confirmed.
 * A pass never deletes local files and never deletes remote messages.
 */
export async function runSyncPass(args: PassArgs): Promise<PassReport> {
  const { pair, scanner, uploader, queue, tracker, now } = args;
  const maxUploads = args.maxUploadsPerPass ?? 50;
  const batchSize = Math.max(1, args.catalogBatchSize ?? 10);
  const confirmTimeoutMs = args.catalogConfirmTimeoutMs ?? CATALOG_CONFIRM_TIMEOUT_MS;
  const report: PassReport = {
    scanned: 0,
    skippedInvalidPaths: 0,
    added: 0,
    changed: 0,
    moved: 0,
    unchanged: 0,
    waitingForStability: 0,
    missingLocally: 0,
    uploaded: 0,
    failed: 0,
    stoppedForFloodWait: false,
    skippedUnusable: 0,
    signature: null,
  };

  const scanned = await scanner.scan(pair);
  report.signature = scanned.signature ?? null;
  report.skippedUnusable = scanned.skipped ?? 0;
  const entries: LocalEntry[] = [];
  for (const e of scanned.entries) {
    const relPath = sanitizeRelPath(e.relPath);
    if (relPath === null || relPath !== e.relPath) {
      report.skippedInvalidPaths++;
      continue;
    }
    entries.push({ ...e, relPath });
  }
  report.scanned = entries.length;

  const currentByPath = new Map(entries.map((e) => [e.relPath, e]));
  const diff = diffLocalTree(args.manifest, entries);
  report.unchanged = diff.unchanged.length;
  report.missingLocally = diff.missingLocally.length;

  // Renames and moves: only the mapping and the TeleDrive entry change. Nothing is uploaded or deleted.
  const moves: MoveRecord[] = [];
  const indexByPath = new Map(args.manifest.map((m, index) => [m.relPath, index]));
  for (const mv of diff.moved) {
    const idx = indexByPath.get(mv.from);
    const toAbsPath = currentByPath.get(mv.to)?.absPath;
    if (idx !== undefined) {
      args.manifest[idx] = { ...args.manifest[idx], relPath: mv.to, ...(toAbsPath ? { absPath: toAbsPath } : {}) };
      moves.push({ from: mv.from, to: mv.to });
    }
    report.moved++;
  }
  if (moves.length > 0 && uploader.applyMoves) await uploader.applyMoves(pair, moves);

  // Jobs (pending or failed) whose file has changed again or disappeared are dropped; the newer
  // version is queued below. Surviving jobs take their platform path from this scan.
  for (const job of queue.toJSON()) {
    if (job.pairId !== pair.id || job.status === "uploading") continue;
    const cur = currentByPath.get(job.relPath);
    if (!cur || fingerprintOf(cur) !== job.fingerprint) queue.remove(job.key);
    else if (cur.absPath) queue.setAbsPath(job.key, cur.absPath);
  }

  const uploadedBefore = new Set(args.manifest.map((m) => m.relPath));
  for (const e of [...diff.added, ...diff.changed]) {
    if (!tracker.observe(e.relPath, e.size, e.mtimeMs, now())) {
      report.waitingForStability++;
      continue;
    }
    const fingerprint = fingerprintOf(e);
    const added = queue.enqueue({
      key: jobKeyOf(pair.id, e.relPath, fingerprint),
      pairId: pair.id,
      relPath: e.relPath,
      size: e.size,
      mtimeMs: e.mtimeMs,
      fingerprint,
      ...(e.absPath ? { absPath: e.absPath } : {}),
    });
    if (added) {
      // Counted once here, when the job is created; a duplicate key is a no-op.
      if (uploadedBefore.has(e.relPath)) report.changed++;
      else report.added++;
    }
  }

  queue.requeueFailed(now());

  // Uploads that finished but are not yet confirmed in the catalog. They stay "uploading" until
  // `flushCatalog` succeeds, so a crash in between leaves them recoverable, never "uploaded".
  const awaiting: SyncJob[] = [];
  let confirmChain: Promise<void> = Promise.resolve();

  const confirmBatch = async (batch: SyncJob[]): Promise<void> => {
    if (batch.length === 0) return;
    try {
      if (uploader.confirmCatalog) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            uploader.confirmCatalog(pair),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("catalog confirm timed out")),
                confirmTimeoutMs,
              );
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
      for (const job of batch) {
        if (queue.get(job.key)?.status !== "uploading") continue;
        queue.markUploaded(job.key);
        queue.remove(job.key);
        upsertManifest(args.manifest, {
          relPath: job.relPath,
          size: job.size,
          mtimeMs: job.mtimeMs,
          fingerprint: job.fingerprint,
          ...(job.absPath ? { absPath: job.absPath } : {}),
        });
        report.uploaded++;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // A slow catalog save is not a broken file. The bytes are already in Telegram.
      // Leave the job pending so the next pass adopts that message instead of failing it.
      const slow = message.includes("timed out");
      for (const job of batch) {
        if (queue.get(job.key)?.status !== "uploading") continue;
        if (slow) {
          queue.release(job.key);
          const current = queue.get(job.key);
          if (current) current.retryAt = now() + CATALOG_RETRY_DELAY_MS;
          continue;
        }
        const attempts = queue.get(job.key)?.attempts ?? 1;
        queue.markFailed(job.key, `catalog: ${message}`, now() + retryBackoffMs(attempts));
        report.failed++;
      }
    }
  };

  const scheduleConfirm = (): void => {
    if (awaiting.length === 0) return;
    const batch = awaiting.splice(0, awaiting.length);
    confirmChain = confirmChain.then(() => confirmBatch(batch), () => confirmBatch(batch));
  };

  let uploadsThisPass = 0;
  try {
    while (uploadsThisPass < maxUploads) {
      if (args.signal?.aborted || args.isCancelled?.()) break;
      const job = queue.nextRunnable(now());
      if (!job) break;
      queue.markUploading(job.key);
      uploadsThisPass++;
      const isUpdate = args.manifest.some((m) => m.relPath === job.relPath);
      try {
        await uploader.upload(job, {
          remoteFolder: remoteFolderFor(pair.targetFolderPath, job.relPath),
          isUpdate,
          pair,
          signal: args.signal,
        });
        awaiting.push(job);
        if (awaiting.length >= batchSize) scheduleConfirm();
      } catch (err) {
        if (args.signal?.aborted) {
          queue.release(job.key);
          break;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (err instanceof FloodWaitError) {
          // FLOOD_WAIT applies to the whole account, so every upload pauses, not only this file.
          queue.markFailed(job.key, message, now() + err.seconds * 1000);
          queue.pauseUntil(now() + err.seconds * 1000);
          report.failed++;
          report.stoppedForFloodWait = true;
          break;
        }
        const attempts = queue.get(job.key)?.attempts ?? 1;
        queue.markFailed(job.key, message, now() + retryBackoffMs(attempts));
        report.failed++;
      }
    }
  } finally {
    scheduleConfirm();
    // Each batch already has its own limit. Waiting here lets a slow save finish
    // instead of marking files failed while the save is still running.
    await confirmChain;
  }
  return report;
}

function upsertManifest(manifest: ManifestEntry[], entry: ManifestEntry): void {
  const idx = manifest.findIndex((m) => m.relPath === entry.relPath);
  if (idx >= 0) manifest[idx] = entry;
  else manifest.push(entry);
}
