import { describe, expect, it } from "vitest";
import { diffLocalTree } from "@/lib/folderSync/diff";
import { fingerprintOf, type LocalEntry, type ManifestEntry } from "@/lib/folderSync/types";

const local = (relPath: string, size: number, mtimeMs: number): LocalEntry => ({ relPath, size, mtimeMs });
const synced = (e: LocalEntry): ManifestEntry => ({ ...e, fingerprint: fingerprintOf(e) });

describe("diffLocalTree", () => {
  it("treats everything as added when nothing was synced before", () => {
    const d = diffLocalTree([], [local("a.jpg", 10, 1), local("b/c.mp4", 20, 2)]);
    expect(d.added.map((e) => e.relPath)).toEqual(["a.jpg", "b/c.mp4"]);
    expect(d.changed).toEqual([]);
    expect(d.unchanged).toEqual([]);
  });

  it("does not report unchanged files again (idempotent rescans)", () => {
    const a = local("a.jpg", 10, 1000);
    const d = diffLocalTree([synced(a)], [a]);
    expect(d.unchanged).toEqual([a]);
    expect(d.added).toEqual([]);
    expect(d.changed).toEqual([]);
  });

  it("detects a changed file when size or mtime differs", () => {
    const old = local("a.jpg", 10, 1000);
    const d = diffLocalTree([synced(old)], [local("a.jpg", 12, 1000)]);
    expect(d.changed.map((e) => e.relPath)).toEqual(["a.jpg"]);
  });

  it("maps a rename with the same size and mtime to a move, not a new upload", () => {
    const old = local("old/a.jpg", 10, 1000);
    const d = diffLocalTree([synced(old)], [local("new/a.jpg", 10, 1000)]);
    expect(d.moved).toEqual([{ from: "old/a.jpg", to: "new/a.jpg" }]);
    expect(d.added).toEqual([]);
  });

  it("treats an ambiguous match as new files instead of guessing a move", () => {
    const m1 = local("x/1.jpg", 10, 1000);
    const m2 = local("x/2.jpg", 10, 1000);
    const d = diffLocalTree([synced(m1), synced(m2)], [local("y/1.jpg", 10, 1000), local("y/2.jpg", 10, 1000)]);
    expect(d.moved).toEqual([]);
    expect(d.added).toHaveLength(2);
    expect(d.missingLocally.sort()).toEqual(["x/1.jpg", "x/2.jpg"]);
  });

  it("stays fast when a folder with many thousands of files is moved", () => {
    const count = 20_000;
    const before = Array.from({ length: count }, (_, i) => synced(local(`old/${i}.jpg`, i, i)));
    const after = Array.from({ length: count }, (_, i) => local(`new/${i}.jpg`, i, i));
    const startedAt = performance.now();
    const d = diffLocalTree(before, after);
    expect(performance.now() - startedAt).toBeLessThan(2_000);
    expect(d.moved).toHaveLength(count);
    expect(d.added).toEqual([]);
  });

  it("reports deleted local files as missing without removing them from the manifest decision", () => {
    const gone = local("gone.jpg", 5, 5);
    const d = diffLocalTree([synced(gone)], []);
    expect(d.missingLocally).toEqual(["gone.jpg"]);
    expect(d.added).toEqual([]);
  });
});
