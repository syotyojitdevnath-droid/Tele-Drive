import { describe, expect, it } from "vitest";
import { SyncQueue } from "@/lib/folderSync/queue";
import { jobKeyOf } from "@/lib/folderSync/types";

const base = (relPath: string, mtimeMs = 1) => ({
  key: jobKeyOf("pair1", relPath, `10:${mtimeMs}`),
  pairId: "pair1",
  relPath,
  size: 10,
  mtimeMs,
  fingerprint: `10:${mtimeMs}`,
});

describe("SyncQueue idempotency", () => {
  it("ignores a second enqueue of the same key (rescans never duplicate uploads)", () => {
    const q = new SyncQueue();
    expect(q.enqueue(base("a.jpg"))).toBe(true);
    expect(q.enqueue(base("a.jpg"))).toBe(false);
    expect(q.toJSON()).toHaveLength(1);
  });

  it("queues a new job for a new version of the same file", () => {
    const q = new SyncQueue();
    q.enqueue(base("a.jpg", 1));
    expect(q.enqueue(base("a.jpg", 2))).toBe(true);
    expect(q.toJSON()).toHaveLength(2);
  });
});

describe("SyncQueue state transitions", () => {
  it("moves pending → uploading → uploaded only in that order", () => {
    const q = new SyncQueue();
    q.enqueue(base("a.jpg"));
    const key = base("a.jpg").key;
    q.markUploaded(key); // ignored: not uploading yet
    expect(q.get(key)?.status).toBe("pending");
    q.markUploading(key);
    expect(q.get(key)?.status).toBe("uploading");
    expect(q.get(key)?.attempts).toBe(1);
    q.markUploaded(key);
    expect(q.get(key)?.status).toBe("uploaded");
  });

  it("returns jobs interrupted mid-upload to pending after a restart, never to uploaded", () => {
    const q = new SyncQueue();
    q.enqueue(base("a.jpg"));
    q.markUploading(base("a.jpg").key);
    const restored = SyncQueue.fromJSON(JSON.parse(JSON.stringify(q.toJSON())));
    expect(restored.recoverInterrupted()).toBe(1);
    expect(restored.get(base("a.jpg").key)?.status).toBe("pending");
  });

  it("requeues a failed job only after its retry time", () => {
    const q = new SyncQueue();
    q.enqueue(base("a.jpg"));
    const key = base("a.jpg").key;
    q.markUploading(key);
    q.markFailed(key, "network", 5000);
    expect(q.requeueFailed(4999)).toBe(0);
    expect(q.requeueFailed(5000)).toBe(1);
    expect(q.get(key)?.status).toBe("pending");
  });

  it("runs the oldest runnable job first and respects retryAt", () => {
    const q = new SyncQueue();
    q.enqueue(base("new.jpg", 200));
    q.enqueue(base("old.jpg", 100));
    expect(q.nextRunnable(0)?.relPath).toBe("old.jpg");
    q.markUploading(base("old.jpg", 100).key);
    q.markFailed(base("old.jpg", 100).key, "x", 10_000);
    expect(q.nextRunnable(0)?.relPath).toBe("new.jpg");
  });
});

describe("SyncQueue persistence", () => {
  it("drops corrupted entries when restoring instead of crashing", () => {
    const valid = { ...base("ok.jpg"), status: "pending", attempts: 0, retryAt: 0 };
    const q = SyncQueue.fromJSON([{ key: 1 }, null, "junk", valid]);
    expect(q.toJSON().map((j) => j.relPath)).toEqual(["ok.jpg"]);
    expect(SyncQueue.fromJSON("not-an-array").toJSON()).toEqual([]);
  });
});
