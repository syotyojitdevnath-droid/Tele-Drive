import { describe, expect, it, beforeEach, vi } from "vitest";
import { useFileStore } from "../../../stores/fileStore";
import { getIndexQueue } from "../../storage/indexQueue";
import { scheduleUploadIndexSave } from "../uploadManager";
import { isUploadStalled, UPLOAD_STALL_MS } from "../uploadStall";
import type { TeleFile } from "../../types";

function file(i: number): TeleFile {
  return {
    id: `f${i}`,
    name: `f${i}.jpg`,
    size: 20,
    mime: "image/jpeg",
    folderPath: "/Photos",
    messageId: i + 1,
    channelId: "chan",
    uploadedAt: i,
    starred: false,
    trashed: false,
  };
}

describe("upload index persistence", () => {
  beforeEach(() => {
    useFileStore.setState({
      files: [],
      uploadQueue: [],
      indexLoadState: "ready",
      indexLoadError: null,
      bootstrapComplete: true,
      indexQueueState: "idle",
    });
  });

  it("enqueues 804 confirmed files immediately while uploads are still marked uploading", async () => {
    const files = Array.from({ length: 804 }, (_, i) => file(i));
    useFileStore.getState().setFiles(files);
    useFileStore.getState().addToQueue({
      id: "still-uploading",
      name: "tail.jpg",
      size: 20,
      progress: 10,
      status: "uploading",
      folderPath: "/Photos",
    });
    const committed: number[] = [];
    getIndexQueue("chan").setCommitImplForTests(async (state) => {
      committed.push(state.length);
    });

    scheduleUploadIndexSave("chan", false, files);
    await vi.waitFor(() => {
      expect(committed.length).toBeGreaterThan(0);
    });
    expect(committed[0]).toBe(804);
    expect(useFileStore.getState().files).toHaveLength(804);
  });

  it("a stale 728-file save does not drop confirmed files still in the store", async () => {
    const files = Array.from({ length: 804 }, (_, i) => file(i));
    useFileStore.getState().setFiles(files);
    const committed: number[] = [];
    getIndexQueue("chan-stale").setCommitImplForTests(async (state) => {
      committed.push(state.length);
    });
    scheduleUploadIndexSave("chan-stale", true, files.slice(0, 728));
    await vi.waitFor(() => {
      expect(committed.length).toBeGreaterThan(0);
    });
    expect(committed[committed.length - 1]).toBe(804);
  });
});

describe("upload stall", () => {
  it("treats a worker with no progress for five minutes as stuck", () => {
    const started = 1_000;
    expect(isUploadStalled(started, started + UPLOAD_STALL_MS - 1)).toBe(false);
    expect(isUploadStalled(started, started + UPLOAD_STALL_MS)).toBe(true);
  });
});
