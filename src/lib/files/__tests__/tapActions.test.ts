import { describe, expect, it } from "vitest";
import { createOpenGate, isSingleTapPreviewable, isVideoFile } from "@/lib/files/tapActions";

describe("isVideoFile", () => {
  it("recognises videos by MIME type or by extension", () => {
    expect(isVideoFile({ name: "clip.bin", mime: "video/mp4" })).toBe(true);
    expect(isVideoFile({ name: "holiday.MKV", mime: "" })).toBe(true);
    expect(isVideoFile({ name: "movie.3gp", mime: null })).toBe(true);
  });

  it("does not classify images, audio or documents as video", () => {
    expect(isVideoFile({ name: "photo.jpg", mime: "image/jpeg" })).toBe(false);
    expect(isVideoFile({ name: "song.mp3", mime: "audio/mpeg" })).toBe(false);
    expect(isVideoFile({ name: "report.pdf", mime: "application/pdf" })).toBe(false);
    expect(isVideoFile({ name: "noextension", mime: "" })).toBe(false);
  });
});

describe("isSingleTapPreviewable", () => {
  it("opens browser images and videos on a single tap", () => {
    expect(isSingleTapPreviewable({ name: "a.png", mime: "image/png" })).toBe(true);
    expect(isSingleTapPreviewable({ name: "a.mp4", mime: "video/mp4" })).toBe(true);
  });

  it("keeps select-on-tap for other types", () => {
    expect(isSingleTapPreviewable({ name: "a.pdf", mime: "application/pdf" })).toBe(false);
    expect(isSingleTapPreviewable({ name: "a.heic", mime: "image/heic" })).toBe(false);
    expect(isSingleTapPreviewable({ name: "a.zip", mime: "application/zip" })).toBe(false);
  });
});

describe("createOpenGate", () => {
  it("allows the first open of a file", () => {
    const gate = createOpenGate(700, () => 0);
    expect(gate.tryOpen("file-1")).toBe(true);
  });

  it("blocks the second open of the same file inside the window (click then dblclick)", () => {
    let t = 1000;
    const gate = createOpenGate(700, () => t);
    expect(gate.tryOpen("file-1")).toBe(true);
    t += 120;
    expect(gate.tryOpen("file-1")).toBe(false);
    t += 120;
    expect(gate.tryOpen("file-1")).toBe(false);
  });

  it("allows opening the same file again after the window passes", () => {
    let t = 0;
    const gate = createOpenGate(700, () => t);
    expect(gate.tryOpen("file-1")).toBe(true);
    t += 900;
    expect(gate.tryOpen("file-1")).toBe(true);
  });

  it("never blocks a different file", () => {
    let t = 0;
    const gate = createOpenGate(700, () => t);
    expect(gate.tryOpen("file-1")).toBe(true);
    t += 10;
    expect(gate.tryOpen("file-2")).toBe(true);
  });
});
