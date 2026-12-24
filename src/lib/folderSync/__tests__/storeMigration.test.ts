import { describe, expect, it } from "vitest";
import { createFolderSyncStore, FOLDER_SYNC_STORAGE_KEY } from "@/lib/folderSync/store";
import type { SyncJob } from "@/lib/folderSync/types";
import { memoryStorage } from "./fakes";

function failedJob(pairId: string, relPath: string): SyncJob {
  return { key: `${pairId}:${relPath}`, pairId, relPath, size: 1, mtimeMs: 1, fingerprint: "1:1", status: "failed", attempts: 2, retryAt: 0 };
}

describe("Folder Sync store: app updates", () => {
  it("keeps saved pairs and failed jobs when the stored version differs from the app's", () => {
    const storage = memoryStorage();
    const first = createFolderSyncStore(storage);
    first.getState().addPair(
      {
        sourceLabel: "Camera",
        sourceUri: "/storage/emulated/0/DCIM/Camera",
        targetChannelId: "-100",
        targetFolderPath: "/Phone",
      },
      "p1",
      10,
    );
    first.getState().setQueue("p1", [failedJob("p1", "failed.jpg")]);

    // Simulate the data an older build wrote: same content, different version number.
    const saved = JSON.parse(storage.getItem(FOLDER_SYNC_STORAGE_KEY) as string);
    storage.setItem(FOLDER_SYNC_STORAGE_KEY, JSON.stringify({ ...saved, version: 0 }));

    const reloaded = createFolderSyncStore(storage);
    expect(reloaded.getState().pairs.map((p) => p.id)).toEqual(["p1"]);
    expect(reloaded.getState().queues.p1.map((j) => j.relPath)).toEqual(["failed.jpg"]);
  });
});
