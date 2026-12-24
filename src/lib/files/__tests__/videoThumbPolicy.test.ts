import { describe, expect, it } from "vitest";
import {
  BLACK_FRAME_MEAN_LUMA,
  meanLuminance,
  pickBestFrameIndex,
  resolveThumbState,
  streamSeekCandidates,
  videoSeekCandidates,
} from "@/lib/files/videoThumbPolicy";

describe("videoSeekCandidates", () => {
  it("uses only the first frame when the duration is unknown or tiny", () => {
    expect(videoSeekCandidates(0)).toEqual([0]);
    expect(videoSeekCandidates(Number.NaN)).toEqual([0]);
    expect(videoSeekCandidates(0.3)).toEqual([0]);
  });

  it("never starts in the first second of a normal clip", () => {
    const times = videoSeekCandidates(120);
    expect(times[0]).toBeGreaterThanOrEqual(1);
    expect(times[0]).toBeLessThanOrEqual(8);
  });

  it("keeps every candidate inside the clip and unique", () => {
    for (const duration of [1.2, 4, 9, 60, 3600]) {
      const times = videoSeekCandidates(duration);
      expect(times.length).toBeGreaterThan(0);
      expect(new Set(times).size).toBe(times.length);
      for (const t of times) {
        expect(t).toBeGreaterThanOrEqual(0);
        expect(t).toBeLessThan(duration);
      }
    }
  });

  it("scales the first candidate with duration for long videos (bounded)", () => {
    expect(videoSeekCandidates(3600)[0]).toBe(8);
    expect(videoSeekCandidates(20)[0]).toBeCloseTo(3, 1);
  });
});

describe("meanLuminance and frame choice", () => {
  it("returns 0 for black pixels and 255 for white pixels", () => {
    expect(meanLuminance(new Uint8ClampedArray(64))).toBe(0);
    const white = new Uint8ClampedArray(64).fill(255);
    expect(meanLuminance(white)).toBeCloseTo(255, 3);
  });

  it("detects a near-black frame below the threshold", () => {
    const dark = new Uint8ClampedArray(400).fill(3);
    for (let i = 3; i < dark.length; i += 4) dark[i] = 255; // alpha channel is ignored
    expect(meanLuminance(dark)).toBeLessThan(BLACK_FRAME_MEAN_LUMA);
  });

  it("picks the brightest candidate frame", () => {
    expect(pickBestFrameIndex([2, 80, 40])).toBe(1);
  });

  it("returns null when every candidate frame is black, so the UI shows a fallback instead", () => {
    expect(pickBestFrameIndex([0, 3, 5])).toBeNull();
    expect(pickBestFrameIndex([])).toBeNull();
  });
});

describe("resolveThumbState", () => {
  it("is ready only while a URL exists and has not failed to load", () => {
    expect(resolveThumbState({ url: "blob:x", resolved: "blob:x", loadFailed: false })).toBe("ready");
    expect(resolveThumbState({ url: "blob:x", resolved: "blob:x", loadFailed: true })).toBe("none");
  });

  it("is pending while the request has not finished", () => {
    expect(resolveThumbState({ url: undefined, resolved: undefined, loadFailed: false })).toBe("pending");
  });

  it("is none when the request finished without a thumbnail", () => {
    expect(resolveThumbState({ url: undefined, resolved: "", loadFailed: false })).toBe("none");
  });
});

describe("streamSeekCandidates", () => {
  it("stays near the start, so that little has to be downloaded", () => {
    expect(streamSeekCandidates(600)).toEqual([2, 6]);
    expect(streamSeekCandidates(4)).toEqual([1.2, 2.4]);
    expect(streamSeekCandidates(NaN)).toEqual([0]);
  });
});
