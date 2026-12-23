/**
 * A file that is still being copied changes size or mtime. It is uploaded only after its size and
 * mtime have stayed the same for `windowMs`, and only once it is readable.
 */
export const DEFAULT_STABILITY_WINDOW_MS = 5_000;
/** Nothing has written to such a file for a while, so the first look is enough. */
export const SETTLED_AGE_MS = 60_000;

interface Observation {
  size: number;
  mtimeMs: number;
  stableSince: number;
}

export class StabilityTracker {
  private readonly seen = new Map<string, Observation>();

  constructor(private readonly windowMs = DEFAULT_STABILITY_WINDOW_MS) {}

  /** Records what was seen for a path at `nowMs`. Returns true when the file is stable enough to upload. */
  observe(relPath: string, size: number, mtimeMs: number, nowMs: number): boolean {
    const prev = this.seen.get(relPath);
    if (!prev || prev.size !== size || prev.mtimeMs !== mtimeMs) {
      this.seen.set(relPath, { size, mtimeMs, stableSince: nowMs });
      // A time of 0 means that the provider does not know it. A changed file always waits.
      const isSettled = !prev && mtimeMs > 0 && nowMs - mtimeMs >= SETTLED_AGE_MS;
      return this.windowMs <= 0 || isSettled;
    }
    return nowMs - prev.stableSince >= this.windowMs;
  }

  forget(relPath: string): void {
    this.seen.delete(relPath);
  }

  get size(): number {
    return this.seen.size;
  }
}
