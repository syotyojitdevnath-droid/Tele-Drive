import type { SyncJob, JobStatus } from "@/lib/folderSync/types";

/**
 * Durable, idempotent job queue for Folder Sync.
 * - Enqueueing the same key twice is a no-op, so rescans never duplicate uploads.
 * - A job becomes "uploaded" only through markUploaded(), which the engine calls after the uploader
 *   has confirmed the Telegram message and the catalog write.
 * - Jobs left "uploading" by a crash or app kill are returned to "pending" by recoverInterrupted().
 */
export class SyncQueue {
  private jobs = new Map<string, SyncJob>();
  /** Account-wide pause (Telegram FLOOD_WAIT). No job runs before this time. */
  private pausedUntilMs = 0;

  get pausedUntil(): number {
    return this.pausedUntilMs;
  }

  pauseUntil(timeMs: number): void {
    this.pausedUntilMs = Math.max(this.pausedUntilMs, timeMs);
  }

  setPausedUntil(timeMs: number): void {
    this.pausedUntilMs = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : 0;
  }

  static fromJSON(raw: unknown): SyncQueue {
    const q = new SyncQueue();
    if (!Array.isArray(raw)) return q;
    for (const item of raw) {
      if (!isSyncJob(item)) continue;
      q.jobs.set(item.key, item);
    }
    return q;
  }

  toJSON(): SyncJob[] {
    return Array.from(this.jobs.values());
  }

  /** Removes a job (for example a pending job whose file changed again, or a completed job). */
  remove(key: string): void {
    this.jobs.delete(key);
  }

  get(key: string): SyncJob | undefined {
    return this.jobs.get(key);
  }

  /** The scan is the authority for where a file is now, so a surviving job takes its path from it. */
  setAbsPath(key: string, absPath: string): void {
    const job = this.jobs.get(key);
    if (job && job.absPath !== absPath) job.absPath = absPath;
  }

  /**
   * Adds a pending job for a content version not in the queue yet. A key that is already queued,
   * running or failed is left as it is: a failed job waits for its retry time (requeueFailed), so a
   * rescan never bypasses the backoff.
   */
  enqueue(job: Omit<SyncJob, "status" | "attempts" | "retryAt">): boolean {
    if (this.jobs.has(job.key)) return false;
    this.jobs.set(job.key, { ...job, status: "pending", attempts: 0, retryAt: 0 });
    return true;
  }

  /** The next job that may run now, oldest first. */
  nextRunnable(now: number): SyncJob | undefined {
    if (now < this.pausedUntilMs) return undefined;
    let best: SyncJob | undefined;
    for (const job of this.jobs.values()) {
      if (job.status !== "pending" || job.retryAt > now) continue;
      if (!best || job.mtimeMs < best.mtimeMs) best = job;
    }
    return best;
  }

  markUploading(key: string): void {
    this.transition(key, "pending", "uploading", (j) => {
      j.attempts += 1;
    });
  }

  /** Only call after the uploader confirmed both the Telegram message and the catalog entry. */
  markUploaded(key: string): void {
    this.transition(key, "uploading", "uploaded", (j) => {
      j.lastError = undefined;
    });
  }

  markFailed(key: string, error: string, retryAt: number): void {
    const job = this.jobs.get(key);
    if (!job || job.status !== "uploading") return;
    job.status = "failed";
    job.lastError = error;
    job.retryAt = retryAt;
  }

  /** An upload was stopped on purpose. It runs again later and does not count as a failure. */
  release(key: string): void {
    const job = this.jobs.get(key);
    if (!job || job.status !== "uploading") return;
    job.status = "pending";
    job.attempts = Math.max(0, job.attempts - 1);
  }

  /** The earliest time a failed job runs again, or null when none is waiting. */
  nextRetryAt(): number | null {
    let next: number | null = null;
    for (const job of this.jobs.values()) {
      if (job.status === "failed" && (next === null || job.retryAt < next)) next = job.retryAt;
    }
    return next;
  }

  /** Puts failed jobs back in the queue when their retry time has come. */
  requeueFailed(now: number): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.status === "failed" && job.retryAt <= now) {
        job.status = "pending";
        count++;
      }
    }
    return count;
  }

  /** A user asked for an attempt now: failed jobs lose their backoff. Account-wide pauses still apply. */
  resetRetryTimes(): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.status === "failed" && job.retryAt > 0) {
        job.retryAt = 0;
        count++;
      }
    }
    return count;
  }

  /** After a restart, interrupted uploads go back to pending. Nothing is marked uploaded here. */
  recoverInterrupted(): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.status === "uploading") {
        job.status = "pending";
        count++;
      }
    }
    return count;
  }

  counts(): Record<JobStatus, number> {
    const out: Record<JobStatus, number> = { pending: 0, uploading: 0, uploaded: 0, failed: 0 };
    for (const job of this.jobs.values()) out[job.status]++;
    return out;
  }

  private transition(key: string, from: JobStatus, to: JobStatus, mutate: (j: SyncJob) => void): void {
    const job = this.jobs.get(key);
    if (!job || job.status !== from) return;
    job.status = to;
    mutate(job);
  }
}

function isSyncJob(v: unknown): v is SyncJob {
  if (!v || typeof v !== "object") return false;
  const j = v as Record<string, unknown>;
  return (
    typeof j.key === "string" &&
    typeof j.pairId === "string" &&
    typeof j.relPath === "string" &&
    typeof j.fingerprint === "string" &&
    typeof j.size === "number" &&
    typeof j.mtimeMs === "number" &&
    typeof j.attempts === "number" &&
    typeof j.retryAt === "number" &&
    (j.status === "pending" || j.status === "uploading" || j.status === "uploaded" || j.status === "failed")
  );
}
