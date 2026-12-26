/**
 * Orchestrates Folder Sync passes. One pass runs at a time across all pairs (a single Telegram
 * upload connection), and every pass reads the phone folder, updates the durable queue and writes a
 * summary the UI can show. A run repeats passes until everything that can be uploaded now is done.
 * Nothing here deletes local or remote data.
 */
import { runSyncPass, type LocalScanner, type PassReport, type SyncUploader } from "@/lib/folderSync/engine";
import { SourceUnavailableError } from "@/lib/folderSync/localTree";
import { SyncQueue } from "@/lib/folderSync/queue";
import { DEFAULT_STABILITY_WINDOW_MS, StabilityTracker } from "@/lib/folderSync/stability";
import type { PairManifest, TelegramSyncAdapter } from "@/lib/folderSync/telegramAdapter";
import type { FolderPair, SyncJob } from "@/lib/folderSync/types";
import { markFolderSyncSending, setFolderSyncPassActive } from "@/lib/folderSync/activity";
import { defaultRuntime, type FolderSyncState, type PairCounts, type PairRuntime, type PairStatus } from "@/lib/folderSync/store";

export type SyncReason = "manual" | "retry" | "start" | "periodic" | "network" | "resume" | "change";

export interface SyncRunnerDeps {
  store: { getState(): FolderSyncState };
  scanner: LocalScanner;
  adapter: TelegramSyncAdapter;
  currentChannelId(): Promise<string | null>;
  isOnline(): boolean;
  /** True once the TeleDrive catalog is loaded. Uploads are not recorded in it before that. */
  catalogReady(): boolean;
  now(): number;
  /** Whether this device can read such a folder at all. */
  isSourceSupported(sourceUri: string): boolean;
  /** Whether the destination folder is in the drive. Only asked for pairs that have synced before. */
  destinationExists?(channelId: string, folderPath: string): boolean;
  /** Asks for another run of this pair after a delay. A newer request replaces the older one. */
  scheduleNext?(pairId: string, delayMs: number): void;
  maxUploadsPerPass?: number;
  /** A file must stay unchanged for this long before it is uploaded. */
  stabilityWindowMs?: number;
}

export interface SyncRunner {
  runPair(pairId: string, reason: SyncReason): Promise<void>;
  runAll(reason: SyncReason): Promise<void>;
  /** Stops the pair's upload, also in the middle of a file. Confirmed parts are not sent again. */
  interrupt(pairId: string): void;
  /** Stops everything that runs or waits, for example on logout or when Android ends background time. */
  stop(): void;
  /** Runs `task` while no pass is running, for changes to a pair's mapping. */
  exclusive<T>(task: () => Promise<T>): Promise<T>;
}

/** Totals of one run, which can consist of several passes. */
interface RunTotals {
  uploaded: number;
}

/** When a job that is not running yet should be tried, including a catalog save that is still finishing. */
function earliestRetry(jobs: SyncJob[], now: number): number | null {
  let next: number | null = null;
  for (const job of jobs) {
    if (job.status !== "pending" && job.status !== "failed") continue;
    if (job.retryAt <= now) continue;
    if (next === null || job.retryAt < next) next = job.retryAt;
  }
  return next;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createSyncRunner(deps: SyncRunnerDeps): SyncRunner {
  let chain: Promise<void> = Promise.resolve();
  let stopCount = 0;
  let current: { pairId: string; controller: AbortController } | null = null;
  const trackers = new Map<string, StabilityTracker>();
  const windowMs = deps.stabilityWindowMs ?? DEFAULT_STABILITY_WINDOW_MS;

  const patch = (pairId: string, value: Partial<PairRuntime>) =>
    deps.store.getState().patchRuntime(pairId, value);
  const runtimeOf = (pairId: string): PairRuntime =>
    deps.store.getState().runtime[pairId] ?? defaultRuntime();
  const pairById = (pairId: string) => deps.store.getState().pairs.find((p) => p.id === pairId);
  const isPairEnabled = (pairId: string): boolean => pairById(pairId)?.enabled ?? false;

  function schedule<T>(task: () => Promise<T>): Promise<T> {
    const next = chain.then(task, task);
    chain = next.then(() => {}, () => {});
    return next;
  }

  function persistQueue(pairId: string, queue: SyncQueue) {
    // A pair that was removed during the pass must not come back through its queue.
    if (!pairById(pairId)) return;
    const jobs: SyncJob[] = queue.toJSON().filter((j) => j.pairId === pairId);
    deps.store.getState().setQueue(pairId, jobs);
  }

  /** Why the pair cannot sync right now, or null when it can. */
  async function blockedBy(pair: FolderPair): Promise<PairStatus | null> {
    if (!pair.enabled) return "paused";
    if (!deps.isSourceSupported(pair.sourceUri)) return "unsupported";
    if (!deps.isOnline()) return "waitingNetwork";
    const channel = await deps.currentChannelId();
    // Never switch a pair to another account or channel silently.
    if (!channel || channel !== pair.targetChannelId) return "destinationUnavailable";
    if (!deps.catalogReady()) return "catalogLoading";
    return null;
  }

  /** Runs one pass. Returns true when more files can be uploaded right away. */
  async function passFor(pair: FolderPair, reason: SyncReason | null, totals: RunTotals): Promise<boolean> {
    const blocked = await blockedBy(pair);
    if (blocked) {
      patch(pair.id, { status: blocked, current: null, ...(blocked === "waitingNetwork" ? {} : { lastError: null }) });
      return false;
    }

    const state = deps.store.getState();
    const runtime = runtimeOf(pair.id);
    const queue = SyncQueue.fromJSON(state.queues[pair.id] ?? []);
    // A job left "uploading" by a previous run is retried; the adopt rule in the adapter prevents duplicates.
    queue.recoverInterrupted();
    if (runtime.pausedUntil && runtime.pausedUntil > deps.now()) queue.setPausedUntil(runtime.pausedUntil);
    if (reason === "manual" || reason === "retry") queue.resetRetryTimes();

    const tracker = trackers.get(pair.id) ?? new StabilityTracker(windowMs);
    trackers.set(pair.id, tracker);

    const controller = new AbortController();
    current = { pairId: pair.id, controller };
    const stopsBefore = stopCount;
    // Keep Android awake for the whole pass, including the folder scan and the catalog save.
    markFolderSyncSending();
    // Between two passes of one run the status stays "uploading".
    patch(pair.id, { ...(reason ? { status: "scanning" as const } : {}), current: null });
    let manifestState: PairManifest | null = null;
    try {
      manifestState = await deps.adapter.openPair(pair);
      const manifest = deps.adapter.snapshot(manifestState, pair);
      if (manifest.length > 0 && deps.destinationExists?.(pair.targetChannelId, pair.targetFolderPath) === false) {
        // The folder was renamed or deleted in TeleDrive. The user decides where new files go.
        patch(pair.id, { status: "destinationMissing", lastError: null });
        return false;
      }
      const inner = deps.adapter.uploader(manifestState, pair);
      const uploader: SyncUploader = {
        upload: (job, target) => {
          markFolderSyncSending();
          const left = queue.counts().pending + 1;
          patch(pair.id, {
            status: "uploading",
            current: { fileName: job.relPath, sent: 0, total: job.size },
            counts: { ...runtimeOf(pair.id).counts, pending: left },
          });
          return inner.upload(job, target);
        },
        confirmCatalog: inner.confirmCatalog,
        applyMoves: inner.applyMoves,
      };
      const report: PassReport = await runSyncPass({
        pair,
        scanner: deps.scanner,
        uploader,
        queue,
        manifest,
        tracker,
        now: deps.now,
        maxUploadsPerPass: deps.maxUploadsPerPass,
        signal: controller.signal,
        isCancelled: () => !isPairEnabled(pair.id) || stopCount !== stopsBefore,
      });
      await deps.adapter.finish(manifestState);
      persistQueue(pair.id, queue);
      totals.uploaded += report.uploaded;
      return applyReport(pair.id, report, queue, totals, stopCount !== stopsBefore || controller.signal.aborted);
    } catch (err) {
      if (manifestState) {
        // The journal already holds every confirmed upload; a failed compaction is retried next pass.
        await deps.adapter.finish(manifestState).catch(() => {});
      }
      persistQueue(pair.id, queue);
      let status: PairStatus = "error";
      if (err instanceof SourceUnavailableError) {
        status = err.reason === "unsupported" ? "unsupported" : err.reason === "missing" ? "sourceMissing" : "permissionNeeded";
      }
      patch(pair.id, { status, current: null, lastScanAt: deps.now(), lastError: errorMessage(err) });
      return false;
    } finally {
      current = null;
    }
  }

  function applyReport(
    pairId: string,
    report: PassReport,
    queue: SyncQueue,
    totals: RunTotals,
    stopped: boolean,
  ): boolean {
    if (!pairById(pairId)) return false;
    const now = deps.now();
    const jobs = queue.toJSON().filter((j) => j.pairId === pairId);
    const pending = jobs.filter((j) => j.status === "pending").length;
    const failed = jobs.filter((j) => j.status === "failed");
    const counts: PairCounts = {
      pending: pending + report.waitingForStability,
      uploaded: totals.uploaded,
      unchanged: report.unchanged,
      skipped: report.skippedInvalidPaths + report.skippedUnusable,
      failed: failed.length,
    };
    const pausedUntil = queue.pausedUntil > now ? queue.pausedUntil : null;
    const more = !stopped && isPairEnabled(pairId) && pausedUntil === null && queue.nextRunnable(now) !== undefined;
    const retryAt = earliestRetry(jobs, now);

    let status: PairStatus;
    if (!isPairEnabled(pairId)) status = "paused";
    else if (more) status = "uploading";
    else if (report.stoppedForFloodWait || pausedUntil !== null) status = "rateLimited";
    else if (failed.length > 0) status = "error";
    else if (pending > 0 || report.waitingForStability > 0) status = "idle";
    else status = "upToDate";

    const catalogWaiting = jobs.some((job) => job.status === "pending" && job.retryAt > now);
    patch(pairId, {
      status,
      counts,
      current: null,
      lastScanAt: now,
      lastSuccessAt:
        report.uploaded > 0 || (!catalogWaiting && failed.length === 0 && !stopped)
          ? now
          : runtimeOf(pairId).lastSuccessAt,
      lastError: failed[0]?.lastError ?? null,
      pausedUntil,
      // Only a folder that is fully uploaded may silence the background check.
      ...(status === "upToDate" && report.signature ? { signature: report.signature } : {}),
    });

    if (!more && !stopped && isPairEnabled(pairId)) {
      const waits: number[] = [];
      if (report.waitingForStability > 0) waits.push(windowMs + 500);
      if (pausedUntil !== null) waits.push(pausedUntil - now + 1_000);
      if (retryAt !== null) waits.push(Math.max(1_000, retryAt - now));
      if (waits.length > 0) deps.scheduleNext?.(pairId, Math.min(...waits));
    }
    return more;
  }

  /** Runs that have not started yet. Several triggers at once then lead to one run, not to several. */
  const waiting = new Map<string, Promise<void>>();

  /** Gives every pair one pass per round, so that a large first sync does not block the others. */
  function run(target: string, select: () => string[], reason: SyncReason): Promise<void> {
    const key = `${target}:${reason === "manual" || reason === "retry"}`;
    const queued = waiting.get(key);
    if (queued) return queued;
    const stopsBefore = stopCount;
    const next = schedule(async () => {
      if (waiting.get(key) === next) waiting.delete(key);
      if (stopCount !== stopsBefore) return;
      setFolderSyncPassActive(true);
      try {
        const totals = new Map<string, RunTotals>();
        let round = select();
        for (let first = true; round.length > 0; first = false) {
          const next: string[] = [];
          for (const pairId of round) {
            const pair = pairById(pairId);
            if (!pair || stopCount !== stopsBefore) continue;
            const total = totals.get(pairId) ?? { uploaded: 0 };
            totals.set(pairId, total);
            if (await passFor(pair, first ? reason : null, total)) next.push(pairId);
          }
          round = next;
        }
      } finally {
        setFolderSyncPassActive(false);
      }
    });
    waiting.set(key, next);
    return next;
  }

  return {
    runPair: (pairId, reason) => run(pairId, () => [pairId], reason),
    runAll: (reason) =>
      run("all", () => deps.store.getState().pairs.filter((p) => p.enabled).map((p) => p.id), reason),
    interrupt(pairId) {
      if (current?.pairId === pairId) current.controller.abort();
    },
    stop() {
      stopCount++;
      waiting.clear();
      current?.controller.abort();
    },
    exclusive: schedule,
  };
}
