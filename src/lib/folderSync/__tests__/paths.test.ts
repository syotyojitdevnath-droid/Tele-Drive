import { describe, expect, it } from "vitest";
import { remoteFolderFor, sanitizeRelPath, sanitizeTargetFolder } from "@/lib/folderSync/paths";

describe("sanitizeRelPath", () => {
  it("keeps normal nested relative paths", () => {
    expect(sanitizeRelPath("Camera/2026/IMG_0001.jpg")).toBe("Camera/2026/IMG_0001.jpg");
  });

  it("normalizes Windows separators and empty or dot segments", () => {
    expect(sanitizeRelPath("a\\b//./c.txt")).toBe("a/b/c.txt");
  });

  it("rejects parent-directory traversal", () => {
    expect(sanitizeRelPath("../secret.txt")).toBeNull();
    expect(sanitizeRelPath("a/../../b")).toBeNull();
  });

  it("rejects control characters and empty input", () => {
    expect(sanitizeRelPath("bad\u0007name.txt")).toBeNull();
    expect(sanitizeRelPath("")).toBeNull();
    expect(sanitizeRelPath("///")).toBeNull();
  });
});

describe("sanitizeTargetFolder", () => {
  it("returns a rooted folder path", () => {
    expect(sanitizeTargetFolder("Phone/Camera")).toBe("/Phone/Camera");
    expect(sanitizeTargetFolder("")).toBe("/");
  });

  it("returns null only when the destination is unsafe", () => {
    expect(sanitizeTargetFolder("../../etc")).toBeNull();
  });
});

describe("remoteFolderFor", () => {
  it("places files under the destination, keeping nested structure", () => {
    expect(remoteFolderFor("/Phone", "a/b/c.jpg")).toBe("/Phone/a/b");
    expect(remoteFolderFor("/Phone/", "a/x.mp4")).toBe("/Phone/a");
  });

  it("places top-level files directly in the destination", () => {
    expect(remoteFolderFor("/Phone", "x.pdf")).toBe("/Phone");
    expect(remoteFolderFor("/", "x.pdf")).toBe("/");
    expect(remoteFolderFor("/", "a/x.pdf")).toBe("/a");
  });
});
