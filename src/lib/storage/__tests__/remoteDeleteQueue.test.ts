import { describe, expect, it, beforeEach } from "vitest";
import type { TeleFile } from "../../types";
import { getIndexQueue, resetQueuesForTests } from "../indexQueue";
import { fileSnapshotKey } from "../snapshotUnion";
import { readIndexedKeys, resetIndexedKeysForTests } from "../indexedKeys";
import { useFileStore } from "../../../stores/fileStore";

function file(id: string, messageId: number): TeleFile {
  return {
    id,
    name: id,
    size: 10,
    mime: "image/jpeg",
    folderPath: "/Photos",
    messageId,
    channelId: "chan",
    uploadedAt: messageId,
    starred: false,
    trashed: false,
  };
}

describe("remote delete is not written back by a waiting index save", () => {
  beforeEach(() => {
    resetQueuesForTests();
    resetIndexedKeysForTests();
  });

  it("strips the deleted file from the snapshot that has not been sent yet", async () => {
    const queue = getIndexQueue("chan");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: string[][] = [];
    queue.setCommitImplForTests(async (state) => {
      seen.push(state.map((item) => item.id));
      if (seen.length === 1) await gate;
    });
    const older = file("older", 10);
    const newest = file("newest", 50);
    const first = queue.enqueue([older, newest]);
    await Promise.resolve();
    const second = queue.enqueue([older, newest]);
    queue.omitFiles([fileSnapshotKey(newest)]);
    release();
    await first;
    await second;
    expect(seen[0]).toEqual(["older", "newest"]);
    expect(seen[1]).toEqual(["older"]);
    expect(readIndexedKeys("chan")?.has(fileSnapshotKey(newest))).toBe(false);
    expect(readIndexedKeys("chan")?.has(fileSnapshotKey(older))).toBe(true);
  });

  it("does not let a later enqueue of the old list put the deleted file back", async () => {
    const queue = getIndexQueue("chan");
    const seen: string[][] = [];
    queue.setCommitImplForTests(async (state) => {
      seen.push(state.map((item) => item.id));
    });
    const older = file("older", 10);
    const newest = file("newest", 50);
    useFileStore.getState().setFiles([older]);
    queue.omitFiles([fileSnapshotKey(newest)]);
    await queue.enqueue([older, newest]);
    expect(seen).toEqual([["older"]]);
    expect(readIndexedKeys("chan")?.has(fileSnapshotKey(newest))).toBe(false);
  });

  it("still saves a file the user restored after the remote delete", async () => {
    const queue = getIndexQueue("chan");
    const seen: string[][] = [];
    queue.setCommitImplForTests(async (state) => {
      seen.push(state.map((item) => item.id));
    });
    const older = file("older", 10);
    const newest = file("newest", 50);
    queue.omitFiles([fileSnapshotKey(newest)]);
    useFileStore.getState().setFiles([older, newest]);
    await queue.enqueue([older, newest]);
    expect(seen).toEqual([["older", "newest"]]);
  });

  it("sends a correction when the delete arrives while a save is already on the wire", async () => {
    const queue = getIndexQueue("chan");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: string[][] = [];
    queue.setCommitImplForTests(async (state) => {
      seen.push(state.map((item) => item.id));
      if (seen.length === 1) await gate;
    });
    const older = file("older", 10);
    const newest = file("newest", 50);
    const pending = queue.enqueue([older, newest]);
    await Promise.resolve();
    queue.omitFiles([fileSnapshotKey(newest)]);
    release();
    await pending;
    expect(seen[0]).toEqual(["older", "newest"]);
    expect(seen[seen.length - 1]).toEqual(["older"]);
    expect(readIndexedKeys("chan")?.has(fileSnapshotKey(newest))).toBe(false);
  });
});
