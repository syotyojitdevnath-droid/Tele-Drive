import { describe, expect, it } from "vitest";
import type { TeleFile } from "../../types";
import { mergeIndexSnapshots, mergeRemotePreservingUnindexedTail, fileSnapshotKey, withoutOmittedFiles } from "../snapshotUnion";

function file(id: string, messageId: number, name = id): TeleFile {
  return {
    id,
    name,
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

describe("mergeIndexSnapshots — upload tail must survive a shorter enqueue", () => {
  it("keeps the 76 confirmed files a stale 728-file snapshot omitted", () => {
    const live = Array.from({ length: 804 }, (_, i) => file(`f${i}`, i + 1));
    const stale = live.slice(0, 728);
    const merged = mergeIndexSnapshots(stale, live, null);
    expect(merged).toHaveLength(804);
    expect(new Set(merged.map((item) => item.id)).size).toBe(804);
  });

  it("does not resurrect a file the live store already deleted", () => {
    const kept = [file("a", 1), file("b", 2)];
    const deleted = file("gone", 3);
    const previous = [...kept, deleted];
    const merged = mergeIndexSnapshots(kept, kept, previous);
    expect(merged.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("keeps two files that share a name when their message ids differ", () => {
    const first = file("id-a", 11, "photo.jpg");
    const second = file("id-b", 12, "photo.jpg");
    const merged = mergeIndexSnapshots([first], [first, second], null);
    expect(merged.map((item) => item.messageId).sort()).toEqual([11, 12]);
  });

  it("does not restore a file the live store already removed", () => {
    const live = [file("a", 1)];
    const stale = [file("a", 1), file("gone", 2)];
    expect(mergeIndexSnapshots(stale, live, null).map((item) => item.id)).toEqual(["a"]);
  });

  it("keeps every local file a shorter remote snapshot omits until that file was in a confirmed index", () => {
    const local = Array.from({ length: 804 }, (_, i) => file(`f${i}`, i + 1));
    const remote = local.slice(0, 728);
    const merged = mergeRemotePreservingUnindexedTail(remote, local);
    expect(merged).toHaveLength(804);

    const withoutOld = local.filter((item) => item.messageId !== 10);
    const prior = new Set(local.map(fileSnapshotKey));
    const deleted = mergeRemotePreservingUnindexedTail(withoutOld, local, {
      previouslyIndexedKeys: prior,
    });
    expect(deleted.some((item) => item.messageId === 10)).toBe(false);
    expect(deleted).toHaveLength(803);
  });

  it("drops a recently indexed file another device deleted, even when it was the newest", () => {
    const older = file("older", 10);
    const newest = file("newest", 50);
    newest.uploadedAt = Date.now();
    const remote = [older];
    const prior = new Set([fileSnapshotKey(older), fileSnapshotKey(newest)]);
    const merged = mergeRemotePreservingUnindexedTail(remote, [older, newest], {
      previouslyIndexedKeys: prior,
    });
    expect(merged.map((item) => item.id)).toEqual(["older"]);
    expect(withoutOmittedFiles([older, newest], new Set([fileSnapshotKey(newest)]))).toEqual([older]);
  });

  it("still keeps an upload that has never been in the index", () => {
    const local = Array.from({ length: 804 }, (_, i) => file(`f${i}`, i + 1));
    const remote = local.slice(0, 728);
    const prior = new Set(remote.map(fileSnapshotKey));
    const merged = mergeRemotePreservingUnindexedTail(remote, local, {
      previouslyIndexedKeys: prior,
    });
    expect(merged).toHaveLength(804);
  });
});
