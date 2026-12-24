import { describe, expect, it } from "vitest";
import { emptyManifest } from "@/lib/backup/manifest";
import { FloodWaitError } from "@/lib/folderSync/engine";
import { isSupportedSource, SourceUnavailableError } from "@/lib/folderSync/localTree";
import { createSyncRunner, type SyncRunnerDeps } from "@/lib/folderSync/runner";
import { isFolderSyncPassActive } from "@/lib/folderSync/activity";
import { createFolderSyncStore } from "@/lib/folderSync/store";
import { createTelegramSyncAdapter, manifestKeyFor } from "@/lib/folderSync/telegramAdapter";
import { jobKeyOf, type LocalEntry } from "@/lib/folderSync/types";
import { fakeTelegram, memoryStorage } from "./fakes";

const root = "/storage/emulated/0/DCIM/Camera";

interface Harness {
  store: ReturnType<typeof createFolderSyncStore>;
  tg: ReturnType<typeof fakeTelegram>;
  runner: ReturnType<typeof createSyncRunner>;
  tree: { entries: LocalEntry[]; error: unknown; scans: number; active: number; maxActive: number };
  clock: { now: number };
  flags: { online: boolean; catalogReady: boolean; channelId: string | null };
}

function harness(opts: { entries?: LocalEntry[]; stabilityWindowMs?: number } = {}): Harness {
  const store = createFolderSyncStore(memoryStorage());
  const tg = fakeTelegram();
  const adapter = createTelegramSyncAdapter(tg.deps);
  const tree = { entries: opts.entries ?? [], error: null as unknown, scans: 0, active: 0, maxActive: 0 };
  const clock = { now: 1_000_000 };
  const flags = { online: true, catalogReady: true, channelId: "-100" as string | null };
  const scanner = {
    async scan() {
      tree.scans++;
      tree.active++;
      tree.maxActive = Math.max(tree.maxActive, tree.active);
      await new Promise((r) => setTimeout(r, 2));
      tree.active--;
      if (tree.error) throw tree.error;
      return { entries: tree.entries.map((e) => ({ ...e, absPath: `${root}/${e.relPath}` })) };
    },
  };
  const deps: SyncRunnerDeps = {
    store,
    scanner,
    adapter,
    currentChannelId: async () => flags.channelId,
    isOnline: () => flags.online,
    catalogReady: () => flags.catalogReady,
    isSourceSupported: (uri) => isSupportedSource(uri, false),
    now: () => clock.now,
    stabilityWindowMs: opts.stabilityWindowMs ?? 0,
  };
  store.getState().addPair(
    { sourceLabel: "Camera", sourceUri: root, targetChannelId: "-100", targetFolderPath: "/Phone" },
    "p1",
    clock.now,
  );
  return { store, tg, runner: createSyncRunner(deps), tree, clock, flags };
}

const photo = (relPath: string, size = 10, mtimeMs = 500): LocalEntry => ({ relPath, size, mtimeMs });

describe("Folder Sync runner: passes", () => {
  it("uploads new files, then reports up to date and uploads nothing on the next pass", async () => {
    const h = harness({ entries: [photo("a.jpg"), photo("nested/b.mp4", 900, 600)] });
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(2);
    expect(h.store.getState().runtime.p1).toMatchObject({ status: "upToDate", counts: { uploaded: 2, failed: 0, pending: 0 } });
    expect(h.store.getState().runtime.p1.lastSuccessAt).toBe(h.clock.now);

    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(2);
    expect(h.store.getState().runtime.p1).toMatchObject({ status: "upToDate", counts: { uploaded: 0, unchanged: 2 } });
  });

  it("leaves no queued jobs after a clean pass", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    await h.runner.runPair("p1", "manual");
    expect(h.store.getState().queues.p1 ?? []).toEqual([]);
  });

  it("does not scan or upload when the pair is paused", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    h.store.getState().setEnabled("p1", false);
    await h.runner.runPair("p1", "manual");
    expect(h.tree.scans).toBe(0);
    expect(h.store.getState().runtime.p1.status).toBe("paused");
  });

  it("waits for the network instead of failing", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    h.flags.online = false;
    await h.runner.runPair("p1", "manual");
    expect(h.tree.scans).toBe(0);
    expect(h.store.getState().runtime.p1.status).toBe("waitingNetwork");
  });

  it("waits for the TeleDrive catalog to load before recording any upload", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    h.flags.catalogReady = false;
    await h.runner.runPair("p1", "start");
    expect(h.tree.scans).toBe(0);
    expect(h.store.getState().runtime.p1.status).toBe("catalogLoading");
    h.flags.catalogReady = true;
    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(1);
  });

  it("never uploads to another account's channel and never switches the pair silently", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    h.flags.channelId = "-999";
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(0);
    expect(h.store.getState().runtime.p1.status).toBe("destinationUnavailable");
    expect(h.store.getState().pairs[0].targetChannelId).toBe("-100");
  });

  it("marks an Android folder address as unsupported on a computer", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    h.store.getState().addPair(
      { sourceLabel: "SAF", sourceUri: "content://tree/x", targetChannelId: "-100", targetFolderPath: "/Other" },
      "p2",
      1,
    );
    await h.runner.runPair("p2", "manual");
    expect(h.store.getState().runtime.p2?.status).toBe("unsupported");
    expect(h.tg.uploads).toHaveLength(0);
  });

  it("asks for the folder again when it is unreadable, and keeps the pair", async () => {
    const h = harness({ entries: [] });
    h.tree.error = new SourceUnavailableError("unreadable");
    await h.runner.runPair("p1", "manual");
    expect(h.store.getState().runtime.p1).toMatchObject({ status: "permissionNeeded" });
    expect(h.store.getState().runtime.p1.lastError).toContain("unreadable");
    expect(h.store.getState().pairs).toHaveLength(1);
  });

  it("stops on FLOOD_WAIT, records the pause, and keeps the other file queued", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 100), photo("b.jpg", 10, 200)] });
    h.tg.failUploadWith = new FloodWaitError(120);
    await h.runner.runPair("p1", "manual");
    const runtime = h.store.getState().runtime.p1;
    expect(runtime.status).toBe("rateLimited");
    expect(runtime.pausedUntil).toBe(h.clock.now + 120_000);
    expect(h.tg.uploads).toHaveLength(0);
    const queue = h.store.getState().queues.p1;
    expect(queue.find((j) => j.relPath === "a.jpg")?.status).toBe("failed");
    expect(queue.find((j) => j.relPath === "b.jpg")?.status).toBe("pending");
  });

  it("never runs two passes at the same time, even when triggered together", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    await Promise.all([h.runner.runPair("p1", "manual"), h.runner.runAll("periodic"), h.runner.runAll("network")]);
    expect(h.tree.maxActive).toBe(1);
    expect(h.tg.uploads).toHaveLength(1);
  });

  it("uploads an interrupted job exactly once after a restart", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 500)] });
    h.store.getState().setQueue("p1", [
      {
        key: jobKeyOf("p1", "a.jpg", "10:500"),
        pairId: "p1",
        relPath: "a.jpg",
        size: 10,
        mtimeMs: 500,
        fingerprint: "10:500",
        status: "uploading",
        attempts: 1,
        retryAt: 0,
      },
    ]);
    await h.runner.runPair("p1", "start");
    expect(h.tg.uploads).toHaveLength(1);
    expect(h.tg.files).toHaveLength(1);
    await h.runner.runPair("p1", "start");
    expect(h.tg.uploads).toHaveLength(1);
  });

  it("does not upload a file until it has been stable for the window", async () => {
    const h = harness({ entries: [photo("copying.mov", 10, 999_000)], stabilityWindowMs: 5_000 });
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(0);
    expect(h.store.getState().runtime.p1.status).toBe("idle");
    h.clock.now += 5_000;
    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(1);
  });
});

describe("Folder Sync runner: catalog and crash safety", () => {
  it("recovers when the catalog save fails: the message is adopted, not uploaded twice", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 500)] });
    h.tg.failSaveWith = new Error("index busy");
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(1);
    expect(h.store.getState().runtime.p1.status).toBe("error");
    expect(h.store.getState().runtime.p1.lastError).toContain("index busy");

    h.tg.failSaveWith = null;
    h.clock.now += 60_000;
    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(1);
    expect(h.tg.files).toHaveLength(1);
    expect(h.store.getState().runtime.p1.status).toBe("upToDate");
  });

  it("finishes a file whose upload succeeded before a crash, without uploading it again", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 500)] });
    const key = manifestKeyFor("p1");
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = {
      mtimeMs: 500,
      size: 10,
      messageId: 77,
      folderPath: "/Phone",
      uploadedAt: "2026-12-20T00:00:00.000Z",
      catalogPending: true,
    };
    h.tg.manifests.set(key, base);
    await h.runner.runPair("p1", "start");
    expect(h.tg.uploads).toHaveLength(0);
    expect(h.tg.files.map((f) => f.messageId)).toEqual([77]);
    expect(h.tg.manifests.get(key)?.entries[`${root}/a.jpg`]?.catalogPending).toBeUndefined();
    expect(h.store.getState().runtime.p1.status).toBe("upToDate");
  });

  it("does not bring back a file that was confirmed and later removed from TeleDrive", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 500)] });
    const key = manifestKeyFor("p1");
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = { mtimeMs: 500, size: 10, messageId: 77, folderPath: "/Phone", uploadedAt: "x" };
    h.tg.manifests.set(key, base);
    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(0);
    expect(h.tg.files).toHaveLength(0);
    expect(h.store.getState().runtime.p1.status).toBe("upToDate");
  });

  it("drops a failed job whose local file has been deleted", async () => {
    const h = harness({ entries: [] });
    h.store.getState().setQueue("p1", [
      {
        key: jobKeyOf("p1", "gone.jpg", "1:1"),
        pairId: "p1",
        relPath: "gone.jpg",
        size: 1,
        mtimeMs: 1,
        fingerprint: "1:1",
        status: "failed",
        attempts: 2,
        retryAt: 0,
        lastError: "read failed",
        absPath: `${root}/gone.jpg`,
      },
    ]);
    await h.runner.runPair("p1", "manual");
    expect(h.store.getState().queues.p1 ?? []).toEqual([]);
    expect(h.tg.uploads).toHaveLength(0);
  });
});

describe("Folder Sync runner: user actions and activity", () => {
  it("Sync now runs a failed file again at once instead of waiting out its backoff", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 500)] });
    h.store.getState().setQueue("p1", [
      {
        key: jobKeyOf("p1", "a.jpg", "10:500"),
        pairId: "p1",
        relPath: "a.jpg",
        size: 10,
        mtimeMs: 500,
        fingerprint: "10:500",
        status: "failed",
        attempts: 1,
        retryAt: h.clock.now + 3_600_000,
        lastError: "network",
      },
    ]);
    await h.runner.runPair("p1", "periodic");
    expect(h.tg.uploads).toHaveLength(0);
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(1);
    expect(h.store.getState().runtime.p1.status).toBe("upToDate");
  });

  it("marks the pass as active only while it runs", async () => {
    const h = harness({ entries: [photo("a.jpg")] });
    const seen: boolean[] = [];
    const scanner = {
      async scan() {
        seen.push(isFolderSyncPassActive());
        return { entries: [{ relPath: "a.jpg", size: 10, mtimeMs: 500, absPath: `${root}/a.jpg` }] };
      },
    };
    const deps: SyncRunnerDeps = {
      store: h.store,
      scanner,
      adapter: createTelegramSyncAdapter(h.tg.deps),
      currentChannelId: async () => "-100",
      isOnline: () => true,
      catalogReady: () => true,
      isSourceSupported: () => true,
      now: () => h.clock.now,
      stabilityWindowMs: 0,
    };
    await createSyncRunner(deps).runPair("p1", "manual");
    expect(seen).toEqual([true]);
    expect(isFolderSyncPassActive()).toBe(false);
  });
});

describe("Folder Sync runner: pause", () => {
  it("stops after the current file when the pair is paused during a pass", async () => {
    const h = harness({ entries: [photo("a.jpg", 10, 100), photo("b.jpg", 10, 200), photo("c.jpg", 10, 300)] });
    h.tg.afterUpload = () => h.store.getState().setEnabled("p1", false);
    await h.runner.runPair("p1", "manual");
    expect(h.tg.uploads).toHaveLength(1);
    expect(h.store.getState().runtime.p1.status).toBe("paused");
    const queued = (h.store.getState().queues.p1 ?? []).filter((j) => j.status === "pending");
    expect(queued.map((j) => j.relPath).sort()).toEqual(["b.jpg", "c.jpg"]);
  });
});
