/**
 * Pure decision logic for video thumbnails, kept free of DOM APIs so it can be unit-tested.
 * The DOM work (seeking, drawing, encoding) lives in thumbnails.ts and calls these helpers.
 */

/** Frames whose mean luminance (0–255) is below this are treated as black / fade-out frames. */
export const BLACK_FRAME_MEAN_LUMA = 10;

/**
 * Candidate seek times in seconds, in preference order. The first second of many videos is a
 * fade-in or black slate, so sampling starts at about 15% of the duration and falls back to later
 * points if a frame turns out to be black. Returns [0] for media without a usable duration.
 */
export function videoSeekCandidates(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0.5) return [0];
  const latest = Math.max(0, duration - 0.25);
  const at = (fraction: number, minSec: number, maxSec: number) =>
    Math.min(latest, Math.min(maxSec, Math.max(minSec, duration * fraction)));
  const times = [at(0.15, 1, 8), at(0.4, 1.5, 20), at(0.7, 2, 40), at(0.05, 0.5, 4)];
  const unique: number[] = [];
  for (const t of times) {
    const rounded = Math.round(t * 10) / 10;
    if (rounded >= 0 && !unique.includes(rounded)) unique.push(rounded);
  }
  return unique;
}

/**
 * Candidate seek times for a video that has to be downloaded for its preview. Many videos hold a full
 * picture only every 5 to 10 seconds, and everything since the last one is needed to show a frame.
 * Early moments are therefore cheaper. The second one helps when the first is still black.
 */
export function streamSeekCandidates(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0.5) return [0];
  const times = [Math.min(2, duration * 0.3), Math.min(6, duration * 0.6)];
  return times.map((t) => Math.round(t * 10) / 10);
}

/** Mean luminance (Rec. 601 weights) of RGBA pixel data, sampling every `stride` pixels. */
export function meanLuminance(rgba: Uint8ClampedArray | Uint8Array, stride = 4): number {
  let sum = 0;
  let count = 0;
  const pixelStride = Math.max(1, stride) * 4;
  for (let i = 0; i + 2 < rgba.length; i += pixelStride) {
    sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    count++;
  }
  return count === 0 ? 0 : sum / count;
}

/** Chooses the brightest candidate frame; returns null when every candidate is black. */
export function pickBestFrameIndex(lumas: number[]): number | null {
  let best = -1;
  let bestLuma = -1;
  lumas.forEach((luma, index) => {
    if (luma > bestLuma) {
      best = index;
      bestLuma = luma;
    }
  });
  if (best < 0 || bestLuma < BLACK_FRAME_MEAN_LUMA) return null;
  return best;
}

export type ThumbState = "ready" | "pending" | "none";

/**
 * What a grid card should show for its thumbnail:
 * - `ready`: a real image URL is available and has not failed to load.
 * - `pending`: thumbnail work is still running (video cards show a skeleton, not a broken glyph).
 * - `none`: no thumbnail could be produced or it failed to load (video cards show a designed fallback).
 */
export function resolveThumbState(input: {
  /** URL resolved for this file, if any. */
  url: string | undefined;
  /** Result of the thumbnail request: undefined = not finished, "" = finished without a thumbnail. */
  resolved: string | undefined;
  /** True when the image URL failed to load in the <img> element. */
  loadFailed: boolean;
}): ThumbState {
  if (input.url && !input.loadFailed) return "ready";
  if (input.loadFailed) return "none";
  if (input.resolved === "") return "none";
  return "pending";
}
