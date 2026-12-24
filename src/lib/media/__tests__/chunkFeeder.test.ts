import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChunkFeeder, findDistantMp4Index, type FeederStatus } from "@/lib/media/chunkFeeder";

/** A loader whose parts finish only when the test says so. */
function manualLoader() {
  const started: number[] = [];
  const open = new Map<number, { resolve: () => void; reject: (e: unknown) => void }>();
  return {
    started,
    load: (part: number) => {
      started.push(part);
      return new Promise<void>((resolve, reject) => open.set(part, { resolve, reject }));
    },
    finish: async (part: number) => {
      open.get(part)!.resolve();
      await vi.advanceTimersByTimeAsync(0);
    },
    fail: async (part: number, error: unknown = new Error("network lost")) => {
      open.get(part)!.reject(error);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("ChunkFeeder", () => {
  it("fetches the awaited part first and only a few at a time", async () => {
    const l = manualLoader();
    const feeder = new ChunkFeeder({ load: l.load, concurrency: 3 });
    feeder.demand({ waiting: 0, missing: [0, 1, 2, 3, 4] });
    expect(l.started).toEqual([0, 1, 2]);
    await l.finish(1);
    expect(l.started).toEqual([0, 1, 2, 3]);
  });

  it("jumps to the new position after a seek and forgets the old read-ahead", async () => {
    const l = manualLoader();
    const feeder = new ChunkFeeder({ load: l.load, concurrency: 2 });
    feeder.demand({ waiting: 0, missing: [0, 1, 2, 3, 4, 5] });
    feeder.demand({ waiting: 500, missing: [500, 501, 502] });
    await l.finish(0);
    await l.finish(1);
    expect(l.started).toEqual([0, 1, 500, 501]);
  });

  it("does not download a part twice, not even from a list that is a moment old", async () => {
    const l = manualLoader();
    const feeder = new ChunkFeeder({ load: l.load, concurrency: 2 });
    feeder.demand({ waiting: 0, missing: [0, 1] });
    feeder.demand({ waiting: 0, missing: [0, 1] });
    await l.finish(0);
    feeder.demand({ waiting: 0, missing: [0, 1, 2] });
    await l.finish(1);
    await l.finish(2);
    expect(l.started).toEqual([0, 1, 2]);
    // Much later the part can be needed again, because large videos reuse their disk space.
    await vi.advanceTimersByTimeAsync(5000);
    feeder.demand({ waiting: 0, missing: [0] });
    expect(l.started).toEqual([0, 1, 2, 0]);
  });

  it("repeats a failed part, reports the problem and recovers", async () => {
    const statuses: FeederStatus[] = [];
    const l = manualLoader();
    const feeder = new ChunkFeeder({ load: l.load, onStatus: (s) => statuses.push(s) });
    feeder.demand({ waiting: 7, missing: [7] });
    await l.fail(7);
    expect(statuses).toEqual(["stalled"]);
    await vi.advanceTimersByTimeAsync(800);
    expect(l.started).toEqual([7, 7]);
    await l.finish(7);
    expect(statuses).toEqual(["stalled", "ok"]);
  });

  it("treats a silent connection as failed instead of waiting forever", async () => {
    const l = manualLoader();
    const feeder = new ChunkFeeder({ load: l.load, partTimeoutMs: 20_000 });
    feeder.demand({ waiting: 3, missing: [3] });
    await vi.advanceTimersByTimeAsync(21_000);
    expect(l.started).toEqual([3, 3]);
  });

  it("gives up after a while, and at once when repeating cannot help", async () => {
    const slow: FeederStatus[] = [];
    const down = new ChunkFeeder({
      load: () => Promise.reject(new Error("offline")),
      onStatus: (s) => slow.push(s),
      giveUpAfterMs: 30_000,
    });
    down.demand({ waiting: 0, missing: [0] });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(slow).toEqual(["stalled"]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(slow).toEqual(["stalled", "failed"]);
    expect(down.closed).toBe(true);

    const fast: FeederStatus[] = [];
    const deleted = new ChunkFeeder({
      load: () => Promise.reject(new Error("MSG_ID_INVALID")),
      onStatus: (s) => fast.push(s),
      isFatal: () => true,
    });
    deleted.demand({ waiting: 0, missing: [0] });
    await vi.advanceTimersByTimeAsync(0);
    expect(fast).toEqual(["failed"]);
  });

  it("stops at its data limit and starts nothing after closing", async () => {
    const statuses: FeederStatus[] = [];
    const l = manualLoader();
    const limited = new ChunkFeeder({ load: l.load, maxParts: 2, onStatus: (s) => statuses.push(s) });
    limited.demand({ waiting: 0, missing: [0, 1, 2, 3] });
    expect(l.started).toEqual([0, 1]);
    expect(statuses).toEqual(["limit"]);

    const other = manualLoader();
    const closed = new ChunkFeeder({ load: other.load, concurrency: 1 });
    closed.demand({ waiting: 0, missing: [0, 1] });
    closed.close();
    await other.finish(0);
    closed.demand({ waiting: 1, missing: [1] });
    expect(other.started).toEqual([0]);
  });
});

function box(type: string, size: number, large = false): Uint8Array {
  const bytes = new Uint8Array(large ? 16 : 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, large ? 1 : size);
  bytes.set(new TextEncoder().encode(type), 4);
  if (large) {
    view.setUint32(8, Math.floor(size / 2 ** 32));
    view.setUint32(12, size % 2 ** 32);
  }
  return bytes;
}

function head(length: number, ...boxes: Array<[at: number, bytes: Uint8Array]>): Uint8Array {
  const out = new Uint8Array(length);
  for (const [at, bytes] of boxes) out.set(bytes, at);
  return out;
}

describe("findDistantMp4Index", () => {
  it("finds an index behind the video data, also above 4 GB", () => {
    expect(findDistantMp4Index(head(1000, [0, box("ftyp", 32)], [32, box("mdat", 900_000)]), 950_000)).toBe(900_032);
    const big = 5 * 2 ** 30;
    expect(findDistantMp4Index(head(1000, [0, box("ftyp", 32)], [32, box("mdat", big, true)]), big + 9000)).toBe(big + 32);
  });

  it("needs nothing when the index comes first", () => {
    const fast = head(1000, [0, box("ftyp", 32)], [32, box("moov", 5000)]);
    expect(findDistantMp4Index(fast, 950_000)).toBeNull();
  });

  it("ignores other formats, damaged files and positions outside the file", () => {
    expect(findDistantMp4Index(new Uint8Array(1000).fill(0x1a), 950_000)).toBeNull();
    expect(findDistantMp4Index(new Uint8Array(4), 4)).toBeNull();
    expect(findDistantMp4Index(head(1000, [0, box("ftyp", 32)], [32, box("free", 0)]), 950_000)).toBeNull();
    expect(findDistantMp4Index(head(1000, [0, box("ftyp", 32)], [32, box("mdat", 900_000)]), 900_032)).toBeNull();
  });
});
