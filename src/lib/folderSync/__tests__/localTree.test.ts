import { describe, expect, it, vi } from "vitest";
import { pathMatchesExclude } from "@/lib/backup/sourceFolders";
import type { FolderListing } from "@/lib/native/androidBridge";
import {
  createAndroidScanner,
  createLocalScanner,
  isAndroidFolder,
  isFilesystemPath,
  isSupportedSource,
  ScanIncompleteError,
  SourceUnavailableError,
  TRANSIENT_EXCLUDES,
  type WalkFn,
} from "@/lib/folderSync/localTree";
import type { FolderPair } from "@/lib/folderSync/types";

const pair: FolderPair = {
  id: "p1",
  sourceLabel: "Camera",
  sourceUri: "/storage/emulated/0/DCIM/Camera",
  targetChannelId: "-100",
  targetFolderPath: "/Phone",
  enabled: true,
  createdAt: 1,
};

function walkReturning(result: Partial<Awaited<ReturnType<WalkFn>>>): WalkFn {
  return vi.fn(async () => ({
    files: [],
    roots: [{ path: pair.sourceUri, status: "ok" }],
    complete: true,
    cancelled: false,
    ...result,
  }));
}

describe("createLocalScanner", () => {
  it("lists files with their platform paths and passes the excludes to the walker", async () => {
    const walk = walkReturning({
      files: [{ absPath: `${pair.sourceUri}/a.jpg`, relPath: "a.jpg", size: 10, mtimeMs: 5 }],
    });
    const scanner = createLocalScanner(walk, ["**/.thumbnails/**"]);
    const { entries } = await scanner.scan(pair);
    expect(entries).toEqual([{ relPath: "a.jpg", size: 10, mtimeMs: 5, absPath: `${pair.sourceUri}/a.jpg` }]);
    expect(walk).toHaveBeenCalledWith({ paths: [pair.sourceUri], excludes: ["**/.thumbnails/**"] });
  });

  it("treats an empty but readable folder as an empty listing", async () => {
    const scanner = createLocalScanner(walkReturning({ roots: [{ path: pair.sourceUri, status: "empty" }] }), []);
    await expect(scanner.scan(pair)).resolves.toEqual({ entries: [], skipped: 0 });
  });

  it("skips empty files, which Telegram cannot store, and says how many", async () => {
    const file = (relPath: string, size: number) => ({ absPath: `${pair.sourceUri}/${relPath}`, relPath, size, mtimeMs: 5 });
    const scanner = createLocalScanner(walkReturning({ files: [file("a.jpg", 10), file("empty.txt", 0)] }), []);
    const result = await scanner.scan(pair);
    expect(result.entries.map((e) => e.relPath)).toEqual(["a.jpg"]);
    expect(result.skipped).toBe(1);
  });

  it("reports a missing folder so the user can choose it again", async () => {
    const scanner = createLocalScanner(walkReturning({ roots: [] }), []);
    await expect(scanner.scan(pair)).rejects.toMatchObject({ reason: "missing" });
  });

  it("reports an unreadable folder (for example after permission was revoked)", async () => {
    const scanner = createLocalScanner(walkReturning({ roots: [{ path: pair.sourceUri, status: "unreadable" }] }), []);
    await expect(scanner.scan(pair)).rejects.toBeInstanceOf(SourceUnavailableError);
    await expect(scanner.scan(pair)).rejects.toMatchObject({ reason: "unreadable" });
  });

  it("never treats an incomplete listing as the truth", async () => {
    const scanner = createLocalScanner(walkReturning({ complete: false }), []);
    await expect(scanner.scan(pair)).rejects.toBeInstanceOf(ScanIncompleteError);
  });

  it("refuses an Android folder address on a computer, without walking anything", async () => {
    const walk = walkReturning({});
    const scanner = createLocalScanner(walk, []);
    await expect(scanner.scan({ ...pair, sourceUri: "content://com.android.externalstorage.documents/tree/primary%3ADCIM" }))
      .rejects.toMatchObject({ reason: "unsupported" });
    expect(walk).not.toHaveBeenCalled();
  });
});

describe("createAndroidScanner", () => {
  const tree = "content://com.android.externalstorage.documents/tree/primary%3ADCIM%2FCamera";
  const androidPair = { ...pair, sourceUri: tree };
  const listing: FolderListing = {
    status: "ok",
    complete: true,
    skipped: 2,
    signature: "1-a-b",
    files: [["trip/a.jpg", `${tree}/document/1`, 10, 5]],
  };

  it("lists the picked folder, asks Android to watch it and keeps its fingerprint", async () => {
    const list = vi.fn(async () => listing);
    await expect(createAndroidScanner(list).scan(androidPair)).resolves.toEqual({
      entries: [{ relPath: "trip/a.jpg", absPath: `${tree}/document/1`, size: 10, mtimeMs: 5 }],
      signature: "1-a-b",
      skipped: 2,
    });
    expect(list).toHaveBeenCalledWith(tree, true);
  });

  it.each(["permission", "missing"] as const)("reports the folder as unavailable: %s", async (status) => {
    const scanner = createAndroidScanner(async () => ({ status }));
    await expect(scanner.scan(androidPair)).rejects.toMatchObject({ name: "SourceUnavailableError", reason: status });
  });

  it("never treats an incomplete listing as the truth", async () => {
    const scanner = createAndroidScanner(async () => ({ ...listing, complete: false }));
    await expect(scanner.scan(androidPair)).rejects.toBeInstanceOf(ScanIncompleteError);
  });

  it("refuses a typed path without asking Android", async () => {
    const list = vi.fn(async () => listing);
    await expect(createAndroidScanner(list).scan(pair)).rejects.toMatchObject({ reason: "unsupported" });
    expect(list).not.toHaveBeenCalled();
  });
});

describe("TRANSIENT_EXCLUDES", () => {
  it.each(["film.mp4.part", "dl/x.crdownload", ".pending-1700-IMG.jpg", "a/.trashed-9-IMG.jpg", "a/b.partial"])(
    "leaves out %s, which is not a finished file",
    (path) => expect(pathMatchesExclude(path, TRANSIENT_EXCLUDES).matches).toBe(true),
  );

  it.each(["film.mp4", "party.jpg", "notes/download.txt", "a/partial.pdf"])("keeps %s", (path) =>
    expect(pathMatchesExclude(path, TRANSIENT_EXCLUDES).matches).toBe(false),
  );
});

describe("isSupportedSource", () => {
  const tree = "content://com.android.externalstorage.documents/tree/primary%3ADCIM";

  it("accepts only picked folders on Android and only paths on a computer", () => {
    expect(isSupportedSource(tree, true)).toBe(true);
    expect(isSupportedSource("/storage/emulated/0/DCIM", true)).toBe(false);
    expect(isSupportedSource(tree, false)).toBe(false);
    expect(isSupportedSource("/home/me/Pictures", false)).toBe(true);
  });

  it("does not take a single document for a folder", () => {
    expect(isAndroidFolder("content://com.android.externalstorage.documents/document/primary%3Aa.jpg")).toBe(false);
  });
});

describe("isFilesystemPath", () => {
  it("accepts absolute paths and rejects document-provider URIs", () => {
    expect(isFilesystemPath("/storage/emulated/0/DCIM")).toBe(true);
    expect(isFilesystemPath("C:\\Users\\me\\Pictures")).toBe(true);
    expect(isFilesystemPath("content://media/external")).toBe(false);
    expect(isFilesystemPath("   ")).toBe(false);
  });
});
