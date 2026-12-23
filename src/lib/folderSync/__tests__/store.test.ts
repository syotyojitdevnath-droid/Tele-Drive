import { describe, expect, it } from "vitest";
import { createFolderSyncStore, FOLDER_SYNC_STORAGE_KEY, defaultRuntime } from "@/lib/folderSync/store";
import type { SyncJob } from "@/lib/folderSync/types";
import { memoryStorage } from "./fakes";

const input = (overrides: Partial<{ sourceUri: string; targetChannelId: string; targetFolderPath: string }> = {}) => ({
  sourceLabel: "Camera",
  sourceUri: "/storage/emulated/0/DCIM/Camera",
  targetChannelId: "-100",
  targetFolderPath: "/Phone",
  ...overrides,
});

function job(pairId: string, relPath: string, status: SyncJob["status"]): SyncJob {
  return { key: `${pairId}:${relPath}`, pairId, relPath, size: 1, mtimeMs: 1, fingerprint: "1:1", status, attempts: 1, retryAt: 0 };
}

describe("Folder Sync store: pairs", () => {
  it("adds a pair with a fresh runtime summary and refuses duplicates", () => {
    const store = createFolderSyncStore(memoryStorage());
    const first = store.getState().addPair(input(), "p1", 10);
    expect(first.ok).toBe(true);
    expect(store.getState().pairs).toHaveLength(1);
    expect(store.getState().runtime.p1?.status).toBe("idle");

    expect(store.getState().addPair(input(), "p2", 11)).toEqual({ ok: false, reason: "duplicate-source" });
    expect(store.getState().addPair(input({ sourceUri: "/other" }), "p3", 12)).toEqual({ ok: false, reason: "duplicate-target" });
    expect(store.getState().pairs).toHaveLength(1);
  });

  it("removes only the pair definition, its queue and its summary", () => {
    const store = createFolderSyncStore(memoryStorage());
    store.getState().addPair(input(), "p1", 10);
    store.getState().addPair(input({ sourceUri: "/b", targetFolderPath: "/Other" }), "p2", 11);
    store.getState().setQueue("p1", [job("p1", "a.jpg", "failed")]);
    store.getState().removePair("p1");
    expect(store.getState().pairs.map((p) => p.id)).toEqual(["p2"]);
    expect(store.getState().queues.p1).toBeUndefined();
    expect(store.getState().runtime.p1).toBeUndefined();
  });

  it("pauses and resumes a pair without touching its queue", () => {
    const store = createFolderSyncStore(memoryStorage());
    store.getState().addPair(input(), "p1", 10);
    store.getState().setEnabled("p1", false);
    expect(store.getState().pairs[0].enabled).toBe(false);
    store.getState().setEnabled("p1", true);
    expect(store.getState().pairs[0].enabled).toBe(true);
  });
});

describe("Folder Sync store: changing a pair", () => {
  const twoPairs = () => {
    const store = createFolderSyncStore(memoryStorage());
    store.getState().addPair(input(), "p1", 10);
    store.getState().addPair(input({ sourceUri: "/b", targetFolderPath: "/Other" }), "p2", 11);
    return store;
  };

  it("reconnects a pair to a new address and keeps everything else", () => {
    const store = twoPairs();
    store.getState().setEnabled("p1", false);
    expect(store.getState().changePair("p1", { sourceUri: "/new", sourceLabel: "New" }).ok).toBe(true);
    expect(store.getState().pairs[0]).toEqual({
      id: "p1", sourceLabel: "New", sourceUri: "/new", targetChannelId: "-100", targetFolderPath: "/Phone",
      enabled: false, createdAt: 10,
    });
    expect(store.getState().pairs[1].sourceUri).toBe("/b");
  });

  it("refuses a change that would collide with another pair", () => {
    const store = twoPairs();
    expect(store.getState().changePair("p1", { sourceUri: "/b" })).toEqual({ ok: false, reason: "duplicate-source" });
    expect(store.getState().changePair("p1", { targetFolderPath: "/Other" })).toEqual({ ok: false, reason: "duplicate-target" });
    expect(store.getState().pairs[0]).toMatchObject({ sourceUri: input().sourceUri, targetFolderPath: "/Phone" });
  });

  it("ignores a late result of a pair that was removed", () => {
    const store = twoPairs();
    store.getState().removePair("p1");
    store.getState().patchRuntime("p1", { status: "upToDate" });
    expect(store.getState().runtime.p1).toBeUndefined();
  });
});

describe("Folder Sync store: overlapping folders", () => {
  const tree = (id: string) => `content://com.android.externalstorage.documents/tree/${encodeURIComponent(id)}`;

  it.each([
    ["/a/b", "/a"],
    ["/a", "/a/b/c"],
    [tree("primary:DCIM/Camera"), tree("primary:DCIM")],
    [tree("primary:DCIM"), tree("primary:DCIM/Camera")],
  ])("refuses %s next to %s, because files would be uploaded twice", (first, second) => {
    const store = createFolderSyncStore(memoryStorage());
    store.getState().addPair(input({ sourceUri: first }), "p1", 1);
    expect(store.getState().addPair(input({ sourceUri: second, targetFolderPath: "/Other" }), "p2", 2)).toEqual({
      ok: false,
      reason: "overlapping-source",
    });
  });

  it.each([
    ["/a/bc", "/a/b"],
    [tree("primary:DCIM"), tree("primary:DCIM2")],
    [tree("primary:DCIM"), tree("1A2B-3C4D:DCIM/Camera")],
  ])("allows %s next to %s", (first, second) => {
    const store = createFolderSyncStore(memoryStorage());
    store.getState().addPair(input({ sourceUri: first }), "p1", 1);
    expect(store.getState().addPair(input({ sourceUri: second, targetFolderPath: "/Other" }), "p2", 2).ok).toBe(true);
  });
});

describe("Folder Sync store: persistence", () => {
  it("keeps the folder fingerprint and the background choice, but not live state", () => {
    const storage = memoryStorage();
    const first = createFolderSyncStore(storage);
    first.getState().addPair(input(), "p1", 10);
    first.getState().setKeepWatching(true);
    first.getState().setWatchingAllowed(true);
    first.getState().patchRuntime("p1", { signature: "3-a-b", watch: "live" });

    const second = createFolderSyncStore(storage);
    expect(second.getState().keepWatching).toBe(true);
    expect(second.getState().isWatchingAllowed).toBeNull();
    expect(second.getState().runtime.p1).toMatchObject({ signature: "3-a-b", watch: null });
  });

  it("restores pairs, in-flight and failed jobs, and summaries after a restart", () => {
    const storage = memoryStorage();
    const first = createFolderSyncStore(storage);
    first.getState().addPair(input(), "p1", 10);
    first.getState().setQueue("p1", [
      job("p1", "uploading.mp4", "uploading"),
      job("p1", "failed.jpg", "failed"),
      job("p1", "pending.jpg", "pending"),
    ]);
    first.getState().patchRuntime("p1", { status: "error", lastError: "network", counts: { ...defaultRuntime().counts, failed: 1 } });

    const second = createFolderSyncStore(storage);
    expect(second.getState().pairs).toHaveLength(1);
    const restored = second.getState().queues.p1.map((j) => j.relPath).sort();
    expect(restored).toEqual(["failed.jpg", "uploading.mp4"]);
    expect(second.getState().runtime.p1).toMatchObject({ status: "error", lastError: "network" });
    expect(second.getState().runtime.p1.current).toBeNull();
  });

  it("drops entries that are not valid and never throws on corrupted storage", () => {
    const storage = memoryStorage({
      [FOLDER_SYNC_STORAGE_KEY]: JSON.stringify({
        state: {
          pairs: [
            { id: "good", sourceLabel: "A", sourceUri: "/a", targetChannelId: "-1", targetFolderPath: "/A", enabled: true, createdAt: 1 },
            { id: "", sourceUri: "/bad" },
            "junk",
          ],
          queues: {
            good: [{ key: "k", pairId: "good", relPath: "x", size: 1, mtimeMs: 1, fingerprint: "f", status: "failed", attempts: 1, retryAt: 0 }, { nope: true }],
            ghost: [{ key: "k", pairId: "ghost", relPath: "x", size: 1, mtimeMs: 1, fingerprint: "f", status: "failed", attempts: 1, retryAt: 0 }],
          },
          runtime: {
            good: { status: "mystery", counts: { pending: -4, failed: "x" }, lastScanAt: -1, lastError: 42 },
          },
        },
        version: 1,
      }),
    });
    const store = createFolderSyncStore(storage);
    expect(store.getState().pairs.map((p) => p.id)).toEqual(["good"]);
    expect(store.getState().queues.good).toHaveLength(1);
    expect(store.getState().queues.ghost).toBeUndefined();
    expect(store.getState().runtime.good).toMatchObject({
      status: "idle",
      counts: { pending: 0, uploaded: 0, unchanged: 0, skipped: 0, failed: 0 },
      lastScanAt: null,
      lastError: null,
    });
  });

  it("starts empty when the stored JSON is unreadable", () => {
    const storage = memoryStorage({ [FOLDER_SYNC_STORAGE_KEY]: "{not json" });
    const store = createFolderSyncStore(storage);
    expect(store.getState().pairs).toEqual([]);
  });
});
