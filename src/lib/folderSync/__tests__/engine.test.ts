import { describe, expect, it, vi } from "vitest";
import {
  FloodWaitError,
  retryBackoffMs,
  runSyncPass,
  type LocalScanner,
  type SyncUploader,
} from "@/lib/folderSync/engine";
import { SyncQueue } from "@/lib/folderSync/queue";
import { StabilityTracker } from "@/lib/folderSync/stability";
import { jobKeyOf, type FolderPair, type LocalEntry, type ManifestEntry, type SyncJob } from "@/lib/folderSync/types";

const pair: FolderPair = {
  id: "p1",
  sourceLabel: "Camera",
  sourceUri: "content://tree/camera",
  targetChannelId: "-100123",
  targetFolderPath: "/Phone",
  enabled: true,
  createdAt: 0,
};

/** A scanner whose tree the test can edit between passes. */
function fakeTree(initial: LocalEntry[]) {
  let entries = [...initial];
  const scanner: LocalScanner = { scan: async () => ({ entries: entries.map((e) => ({ ...e })) }) };
  return {
    scanner,
    set(next: LocalEntry[]) {
      entries = [...next];
    },
  };
}

function fakeUploader(impl?: (job: SyncJob) => Promise<void>) {
  const calls: Array<{ job: SyncJob; remoteFolder: string; isUpdate: boolean }> = [];
  const uploader: SyncUploader = {
    upload: vi.fn(async (job, target) => {
      calls.push({ job, remoteFolder: target.remoteFolder, isUpdate: target.isUpdate });
      if (impl) await impl(job);
    }),
  };
  return { uploader, calls };
}

function harness(initial: LocalEntry[], windowMs = 0) {
  let clock = 1_000_000;
  const tree = fakeTree(initial);
  return {
    tree,
    queue: new SyncQueue(),
    manifest: [] as ManifestEntry[],
    tracker: new StabilityTracker(windowMs),
    now: () => clock,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

const photo = (relPath: string, size = 100, mtimeMs = 500): LocalEntry => ({ relPath, size, mtimeMs });

describe("runSyncPass: first sync and idempotency", () => {
  it("uploads every eligible file on the first pass and nothing on the next unchanged pass", async () => {
    const h = harness([photo("a.jpg"), photo("nested/b.mp4", 900, 600)]);
    const { uploader, calls } = fakeUploader();
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };

    const first = await runSyncPass(args);
    expect(first.uploaded).toBe(2);
    expect(calls.map((c) => c.remoteFolder).sort()).toEqual(["/Phone", "/Phone/nested"]);
    expect(calls.every((c) => c.isUpdate === false)).toBe(true);

    const second = await runSyncPass(args);
    expect(second.uploaded).toBe(0);
    expect(second.unchanged).toBe(2);
    expect(calls).toHaveLength(2);
  });

  it("waits for the stability window before uploading a file that is still being copied", async () => {
    const h = harness([photo("copying.mov", 10, 999_000)], 5000);
    const { uploader } = fakeUploader();
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };

    expect((await runSyncPass(args)).waitingForStability).toBe(1);
    h.advance(4000);
    expect((await runSyncPass(args)).uploaded).toBe(0);
    h.advance(1000);
    expect((await runSyncPass(args)).uploaded).toBe(1);
  });
});

describe("runSyncPass: changes, moves and deletes", () => {
  it("uploads a changed file as an update of the same logical item (one manifest entry)", async () => {
    const h = harness([photo("a.jpg", 100, 500)]);
    const { uploader, calls } = fakeUploader();
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };
    await runSyncPass(args);

    h.tree.set([photo("a.jpg", 180, 700)]);
    const report = await runSyncPass(args);
    expect(report.uploaded).toBe(1);
    expect(calls[1].isUpdate).toBe(true);
    expect(h.manifest.filter((m) => m.relPath === "a.jpg")).toHaveLength(1);
    expect(h.manifest[0].size).toBe(180);
  });

  it("handles a rename by updating the mapping only, with no upload", async () => {
    const h = harness([photo("old/a.jpg", 100, 500)]);
    const { uploader } = fakeUploader();
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };
    await runSyncPass(args);
    expect(uploader.upload).toHaveBeenCalledTimes(1);

    h.tree.set([photo("new/a.jpg", 100, 500)]);
    const report = await runSyncPass(args);
    expect(report.moved).toBe(1);
    expect(report.uploaded).toBe(0);
    expect(uploader.upload).toHaveBeenCalledTimes(1);
    expect(h.manifest.map((m) => m.relPath)).toEqual(["new/a.jpg"]);
  });

  it("never deletes anything: a local deletion keeps the manifest entry and calls no remote delete", async () => {
    const h = harness([photo("keep.jpg")]);
    const deleteRemote = vi.fn();
    const { uploader } = fakeUploader();
    const scopedUploader = Object.assign(uploader, { delete: deleteRemote });
    const args = { pair, scanner: h.tree.scanner, uploader: scopedUploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };
    await runSyncPass(args);

    h.tree.set([]);
    const report = await runSyncPass(args);
    expect(report.missingLocally).toBe(1);
    expect(report.uploaded).toBe(0);
    expect(deleteRemote).not.toHaveBeenCalled();
    expect(h.manifest.map((m) => m.relPath)).toEqual(["keep.jpg"]);
  });

  it("skips unsafe relative paths reported by the scanner", async () => {
    const h = harness([{ relPath: "../escape.txt", size: 1, mtimeMs: 1 }, photo("ok.jpg")]);
    const { uploader } = fakeUploader();
    const report = await runSyncPass({ pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now });
    expect(report.skippedInvalidPaths).toBe(1);
    expect(report.uploaded).toBe(1);
  });
});

describe("runSyncPass: failures, FloodWait and recovery", () => {
  it("stops the pass on FLOOD_WAIT and retries that job only after the wait", async () => {
    const h = harness([photo("a.jpg"), photo("b.jpg", 100, 600)]);
    let fail = true;
    const { uploader } = fakeUploader(async () => {
      if (fail) {
        fail = false;
        throw new FloodWaitError(30);
      }
    });
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };

    const first = await runSyncPass(args);
    expect(first.stoppedForFloodWait).toBe(true);
    expect(first.uploaded).toBe(0);

    h.advance(29_000);
    expect((await runSyncPass(args)).uploaded).toBe(0);
    h.advance(1_000);
    const later = await runSyncPass(args);
    expect(later.uploaded).toBe(2);
    expect(h.manifest).toHaveLength(2);
  });

  it("keeps a failed upload out of the manifest and retries it with backoff", async () => {
    const h = harness([photo("a.jpg")]);
    let attempts = 0;
    const { uploader } = fakeUploader(async () => {
      attempts++;
      if (attempts < 2) throw new Error("network down");
    });
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };

    expect((await runSyncPass(args)).failed).toBe(1);
    expect(h.manifest).toEqual([]);
    h.advance(retryBackoffMs(1));
    expect((await runSyncPass(args)).uploaded).toBe(1);
    expect(h.manifest).toHaveLength(1);
  });

  it("after a restart, an interrupted upload is re-run once and produces one manifest entry", async () => {
    const h = harness([photo("a.jpg")]);
    const { uploader } = fakeUploader();
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };
    await runSyncPass(args);
    const key = jobKeyOf("p1", "b.jpg", "1:1");
    h.queue.enqueue({ key, pairId: "p1", relPath: "b.jpg", size: 1, mtimeMs: 1, fingerprint: "1:1" });
    h.queue.markUploading(key); // the app was killed here, mid-upload

    const restored = SyncQueue.fromJSON(JSON.parse(JSON.stringify(h.queue.toJSON())));
    expect(restored.recoverInterrupted()).toBe(1);
    const restartArgs = { ...args, queue: restored };
    h.tree.set([photo("a.jpg"), { relPath: "b.jpg", size: 1, mtimeMs: 1 }]);
    const report = await runSyncPass(restartArgs);
    expect(report.uploaded).toBe(1);
    expect(uploader.upload).toHaveBeenCalledTimes(2);
    expect(h.manifest.filter((m) => m.relPath === "b.jpg")).toHaveLength(1);
  });

  it("respects the per-pass upload limit", async () => {
    const files = Array.from({ length: 5 }, (_, i) => photo(`f${i}.jpg`, 10, 100 + i));
    const h = harness(files);
    const { uploader } = fakeUploader();
    const report = await runSyncPass({ pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now, maxUploadsPerPass: 2 });
    expect(report.uploaded).toBe(2);
    expect(h.queue.counts().pending).toBe(3);
  });
});

describe("retryBackoffMs", () => {
  it("grows exponentially and is capped at one hour", () => {
    expect(retryBackoffMs(1)).toBe(60_000);
    expect(retryBackoffMs(2)).toBe(120_000);
    expect(retryBackoffMs(20)).toBe(60 * 60_000);
  });
});

describe("runSyncPass: catalog confirmation", () => {
  it("does not mark a file uploaded until the catalog save is confirmed", async () => {
    const h = harness([photo("a.jpg")]);
    let confirmed = false;
    const uploader: SyncUploader = {
      upload: vi.fn(async () => {}),
      confirmCatalog: vi.fn(async () => {
        // At this moment the upload has finished but the catalog has not: the job must not be "uploaded" yet.
        expect(h.queue.toJSON()[0]?.status).toBe("uploading");
        confirmed = true;
      }),
    };
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };
    const report = await runSyncPass(args);
    expect(confirmed).toBe(true);
    expect(report.uploaded).toBe(1);
    expect(h.queue.toJSON()).toEqual([]);
  });

  it("keeps a file out of the manifest when the catalog save fails, and retries after the backoff", async () => {
    const h = harness([photo("a.jpg")]);
    let confirmAttempts = 0;
    const uploader: SyncUploader = {
      upload: vi.fn(async () => {}),
      confirmCatalog: vi.fn(async () => {
        confirmAttempts++;
        if (confirmAttempts === 1) throw new Error("index save failed");
      }),
    };
    const args = { pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now };

    const first = await runSyncPass(args);
    expect(first.failed).toBe(1);
    expect(first.uploaded).toBe(0);
    expect(h.manifest).toEqual([]);
    expect(h.queue.toJSON()[0]?.lastError).toContain("catalog: index save failed");

    h.advance(retryBackoffMs(1));
    const second = await runSyncPass(args);
    expect(second.uploaded).toBe(1);
    expect(h.manifest).toHaveLength(1);
  });

  it("batches catalog saves: one save per batch plus one at the end of the pass", async () => {
    const files = Array.from({ length: 5 }, (_, i) => photo(`f${i}.jpg`, 10, 100 + i));
    const h = harness(files);
    const confirmCatalog = vi.fn(async () => {});
    const uploader: SyncUploader = { upload: vi.fn(async () => {}), confirmCatalog };
    await runSyncPass({ pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now, catalogBatchSize: 2 });
    expect(confirmCatalog).toHaveBeenCalledTimes(3);
    expect(h.manifest).toHaveLength(5);
  });

  it("does not call a slow catalog save a failed upload", async () => {
    const h = harness([photo("a.jpg")]);
    const uploader: SyncUploader = {
      upload: vi.fn(async () => {}),
      confirmCatalog: vi.fn(() => new Promise<void>(() => {})),
    };
    const report = await runSyncPass({
      pair,
      scanner: h.tree.scanner,
      uploader,
      queue: h.queue,
      manifest: h.manifest,
      tracker: h.tracker,
      now: h.now,
      catalogConfirmTimeoutMs: 20,
    });
    expect(report.failed).toBe(0);
    expect(report.uploaded).toBe(0);
    expect(h.manifest).toEqual([]);
    expect(h.queue.toJSON()[0]?.status).toBe("pending");
    expect(h.queue.toJSON()[0]?.lastError).toBeUndefined();
  });

  it("still confirms a catalog save that takes longer than the old 12 second limit", async () => {
    const h = harness([photo("a.jpg")]);
    const uploader: SyncUploader = {
      upload: vi.fn(async () => {}),
      confirmCatalog: vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 30))),
    };
    const report = await runSyncPass({
      pair,
      scanner: h.tree.scanner,
      uploader,
      queue: h.queue,
      manifest: h.manifest,
      tracker: h.tracker,
      now: h.now,
      catalogConfirmTimeoutMs: 200,
    });
    expect(report.uploaded).toBe(1);
    expect(report.failed).toBe(0);
    expect(h.manifest).toHaveLength(1);
  });

  it("confirms uploads that finished before a FLOOD_WAIT stopped the pass", async () => {
    const h = harness([photo("a.jpg", 10, 100), photo("b.jpg", 10, 200)]);
    let calls = 0;
    const uploader: SyncUploader = {
      upload: vi.fn(async () => {
        calls++;
        if (calls === 2) throw new FloodWaitError(60);
      }),
      confirmCatalog: vi.fn(async () => {}),
    };
    const report = await runSyncPass({ pair, scanner: h.tree.scanner, uploader, queue: h.queue, manifest: h.manifest, tracker: h.tracker, now: h.now });
    expect(report.stoppedForFloodWait).toBe(true);
    expect(report.uploaded).toBe(1);
    expect(h.manifest.map((m) => m.relPath)).toEqual(["a.jpg"]);
    expect(uploader.confirmCatalog).toHaveBeenCalledTimes(1);
  });
});
