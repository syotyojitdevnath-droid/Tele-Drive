/**
 * Decides which parts of a video to download next. It has no Telegram or Tauri code, so the rules
 * can be tested alone. The native side (`media_stream.rs`) reports what the player needs.
 */

export interface Demand {
  /** The part the player is waiting for right now, or null. */
  waiting: number | null;
  /** Missing parts from the playback position onwards, nearest first. */
  missing: number[];
}

/**
 * `stalled`: the last attempts failed and are being repeated. `failed`: given up.
 * `limit`: `maxParts` was reached, so nothing more will arrive.
 */
export type FeederStatus = "ok" | "stalled" | "failed" | "limit";

export interface ChunkFeederOptions {
  /** Downloads one part and stores it. */
  load: (part: number, signal: AbortSignal) => Promise<void>;
  onStatus?: (status: FeederStatus, error?: unknown) => void;
  /** Parts downloaded at the same time. */
  concurrency?: number;
  /** Parts fetched ahead of the player. The native side already limits this. */
  readAhead?: number;
  /** Stops downloading after this many parts. Used for preview pictures. */
  maxParts?: number;
  /** Errors that repeating cannot fix, such as a deleted message. */
  isFatal?: (error: unknown) => boolean;
  /** Gives up when nothing arrived for this long. */
  giveUpAfterMs?: number;
  /** A part that takes longer counts as failed. A dead connection does not always report an error. */
  partTimeoutMs?: number;
}

const MAX_URGENT = 6;
/** A list of missing parts can be a moment old. Parts stored since then are not fetched again. */
const JUST_STORED_MS = 4000;
const RETRY_BASE_MS = 700;
const RETRY_MAX_MS = 8000;

export class ChunkFeeder {
  private readonly abort = new AbortController();
  /** Parts a player request waits for. The newest is first, because a seek makes older ones useless. */
  private urgent: number[] = [];
  private ahead: number[] = [];
  private readonly running = new Set<number>();
  private readonly storedAt = new Map<number, number>();
  private started = 0;
  private failuresInRow = 0;
  private failingSince = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private status: FeederStatus = "ok";

  constructor(private readonly options: ChunkFeederOptions) {}

  get closed(): boolean {
    return this.abort.signal.aborted;
  }

  demand({ waiting, missing }: Demand): void {
    if (this.closed) return;
    if (waiting !== null) this.addUrgent(waiting);
    this.ahead = missing.slice(0, this.options.readAhead ?? missing.length);
    this.pump();
  }

  close(): void {
    this.abort.abort();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.urgent = [];
    this.ahead = [];
  }

  private addUrgent(part: number): void {
    this.urgent = [part, ...this.urgent.filter((p) => p !== part)].slice(0, MAX_URGENT);
  }

  private next(): number | undefined {
    for (const queue of [this.urgent, this.ahead]) {
      while (queue.length > 0) {
        const part = queue.shift()!;
        const stored = this.storedAt.get(part);
        if (stored !== undefined && Date.now() - stored < JUST_STORED_MS) continue;
        if (!this.running.has(part)) return part;
      }
    }
    return undefined;
  }

  private pump(): void {
    // After a failure one request at a time tests the connection.
    const limit = this.failuresInRow > 0 ? 1 : this.options.concurrency ?? 4;
    while (!this.closed && !this.retryTimer && this.running.size < limit) {
      const part = this.next();
      if (part === undefined) return;
      if (this.started >= (this.options.maxParts ?? Infinity)) {
        this.close();
        this.setStatus("limit");
        return;
      }
      this.started += 1;
      this.running.add(part);
      void this.run(part);
    }
  }

  private async run(part: number): Promise<void> {
    try {
      await this.loadWithTimeout(part);
      this.storedAt.set(part, Date.now());
      this.failuresInRow = 0;
      this.setStatus("ok");
    } catch (error) {
      if (!this.closed) this.handleFailure(part, error);
    } finally {
      this.running.delete(part);
      this.pump();
    }
  }

  /** The slow attempt is not cancelled: on a very slow connection it may still deliver the part. */
  private async loadWithTimeout(part: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Part ${part} timed out`)), this.options.partTimeoutMs ?? 20_000);
    });
    try {
      await Promise.race([this.options.load(part, this.abort.signal), tooLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  private handleFailure(part: number, error: unknown): void {
    const now = Date.now();
    if (this.failuresInRow === 0) this.failingSince = now;
    this.failuresInRow += 1;
    this.started -= 1;
    const outOfTime = now - this.failingSince >= (this.options.giveUpAfterMs ?? 60_000);
    if (outOfTime || this.options.isFatal?.(error)) {
      this.setStatus("failed", error);
      this.close();
      return;
    }
    this.setStatus("stalled", error);
    this.addUrgent(part);
    if (this.retryTimer) return;
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(this.failuresInRow - 1, 5));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.pump();
    }, delay);
  }

  private setStatus(status: FeederStatus, error?: unknown): void {
    if (status === this.status) return;
    this.status = status;
    this.options.onStatus?.(status, error);
  }
}

/**
 * Looks for the index (`moov`) of an MP4/MOV file. Many phones and cameras write it at the end, and
 * nothing can play without it. Returns the position where it should be when the first part does not
 * contain it, so it can be fetched right away. Returns null for other files.
 */
export function findDistantMp4Index(head: Uint8Array, fileSize: number): number | null {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  let at = 0;
  let boxes = 0;
  while (at + 16 <= head.byteLength) {
    const type = String.fromCharCode(...head.subarray(at + 4, at + 8));
    if (at === 0 && type !== "ftyp") return null;
    if (type === "moov") return null;
    let size = view.getUint32(at);
    if (size === 1) size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
    if (size < 8 || ++boxes > 64) return null;
    at += size;
  }
  return at >= head.byteLength && at + 8 < fileSize ? at : null;
}
