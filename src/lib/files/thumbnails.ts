import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import {
  BLACK_FRAME_MEAN_LUMA,
  meanLuminance,
  pickBestFrameIndex,
  streamSeekCandidates,
  videoSeekCandidates,
} from "@/lib/files/videoThumbPolicy";
import { getClient } from "../telegram/client";
import { canonicalChannelId } from "../telegram/peerId";
import { finalizeDownloadFile, writeDownloadChunk } from "../storage/downloadStreamWriter";
import {
  getFileExtension,
  getMediaMimeType,
  IMAGE_EXTS,
  UNRENDERABLE_IMAGE_EXTS,
  VIDEO_EXTS,
} from "./fileUtils";
import type { TeleFile } from "../types";
import { canStreamMedia, isConnectionError, openMediaStream, whenPlaybackIdle } from "../media/mediaStream";
import { logger } from "@/lib/logger";

export const THUMB_MAX_DIMENSION = 320;
export const LEGACY_IMAGE_THUMB_MAX_BYTES = 5 * 1024 * 1024;
export const LEGACY_VIDEO_THUMB_MAX_BYTES = 12 * 1024 * 1024;
export const PDF_THUMB_MAX_BYTES = 8 * 1024 * 1024;
export const UPLOAD_THUMB_MAX_BYTES = 40 * 1024 * 1024;

const THUMB_BATCH_SIZE = 20;
const LEGACY_THUMB_CONCURRENCY = 2;
/** Thumbnails fetched from Telegram at the same time. */
const THUMB_DOWNLOAD_CONCURRENCY = 4;
/** After a network problem a thumbnail is asked for again, but not before this time. */
const THUMB_RETRY_AFTER_MS = 15_000;
/** A picture that fails to display this often is given up until the app restarts. */
const MAX_BROKEN_IMAGES = 2;
/** Data used at most to make a preview of one video that has none in Telegram (6 MiB). */
const STREAM_THUMB_MAX_PARTS = 24;
const STREAM_THUMB_READ_AHEAD = 1;

const BROWSER_THUMB_IMAGE_EXTS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "avif",
]);

const BROWSER_THUMB_VIDEO_EXTS = new Set(["mp4", "m4v", "webm", "mov", "ogv"]);

function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean((window as any).__TAURI_INTERNALS__)
  );
}

export function isValidRasterImageBytes(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.length < 4) return false;
  // JPEG (FF D8 FF)
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG (89 50 4E 47)
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // GIF8 (47 49 46 38)
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // BMP (42 4D)
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return true;
  // WebP (RIFF....WEBP)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export function isThumbnailEligible(
  file: Pick<TeleFile, "name" | "mime" | "messageId" | "trashed" | "enc">
): boolean {
  if (!file.messageId || file.messageId <= 0 || file.trashed) return false;
  if (file.enc && file.enc.v === 1) return false;
  const ext = getFileExtension(file.name);
  if (UNRENDERABLE_IMAGE_EXTS.has(ext) || ext === "svg") return false;
  const mime = (file.mime || "").toLowerCase();
  if (ext === "pdf" || mime === "application/pdf") return true;
  if (mime.startsWith("image/") || mime.startsWith("video/")) {
    return mime !== "image/svg+xml";
  }
  return IMAGE_EXTS.has(ext) || VIDEO_EXTS.has(ext);
}

export function isLegacyRasterThumbCandidate(
  file: Pick<TeleFile, "name" | "mime" | "size" | "messageId" | "trashed" | "enc">
): boolean {
  if (!isThumbnailEligible(file)) return false;
  if (file.size <= 0 || file.size > LEGACY_IMAGE_THUMB_MAX_BYTES) return false;
  const ext = getFileExtension(file.name);
  if (BROWSER_THUMB_IMAGE_EXTS.has(ext)) return true;
  const mime = (file.mime || "").toLowerCase();
  return (
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    mime === "image/gif" ||
    mime === "image/bmp" ||
    mime === "image/avif"
  );
}

export function isLegacyVideoThumbCandidate(
  file: Pick<TeleFile, "name" | "mime" | "size" | "messageId" | "trashed" | "enc">
): boolean {
  if (!isThumbnailEligible(file)) return false;
  if (file.size <= 0 || file.size > LEGACY_VIDEO_THUMB_MAX_BYTES) return false;
  const ext = getFileExtension(file.name);
  if (BROWSER_THUMB_VIDEO_EXTS.has(ext)) return true;
  const mime = (file.mime || "").toLowerCase();
  return (
    mime === "video/mp4" ||
    mime === "video/webm" ||
    mime === "video/quicktime" ||
    mime === "video/x-m4v"
  );
}

export function isPdfThumbCandidate(
  file: Pick<TeleFile, "name" | "mime" | "size" | "messageId" | "trashed" | "enc">
): boolean {
  if (!isThumbnailEligible(file)) return false;
  if (file.size <= 0 || file.size > PDF_THUMB_MAX_BYTES) return false;
  const ext = getFileExtension(file.name);
  const mime = (file.mime || "").toLowerCase();
  return ext === "pdf" || mime === "application/pdf";
}

export function thumbnailCacheFilename(channelId: string, messageId: number): string {
  const safeChannel = String(channelId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `thumb_${safeChannel}_${messageId}.jpg`;
}

function legacyPreviewCacheFilename(fileName: string, messageId: number): string {
  const ext = getFileExtension(fileName) || "bin";
  return `preview_${messageId}.${ext}`;
}

function getThumbByteSize(t: any): number | null {
  if (typeof t?.size === "number" && Number.isFinite(t.size)) {
    return t.size;
  }
  if (Array.isArray(t?.sizes) && t.sizes.length > 0) {
    const nums = t.sizes.map(Number).filter((n: number) => Number.isFinite(n) && n > 0);
    if (nums.length > 0) return Math.max(...nums);
  }
  return null;
}

function getThumbClassName(t: any): string {
  return t?.className || t?.constructor?.name || "";
}

/**
 * Selects the best compact thumbnail object from a Telegram `MessageMedia`
 * while ignoring vector outline paths (`PhotoPathSize`). Returns `null` if no
 * thumbnail exists so callers never accidentally fall back to a full download.
 */
export function pickBestTelegramThumb(media: any): any | null {
  const rawSizes: any[] | undefined =
    media?.document?.thumbs ?? media?.photo?.sizes;
  if (!Array.isArray(rawSizes) || rawSizes.length === 0) {
    return null;
  }

  const valid = rawSizes.filter((s) => {
    if (!s || typeof s !== "object") return false;
    if (getThumbClassName(s) === "PhotoPathSize") return false;
    return true;
  });

  if (valid.length === 0) return null;

  // Prefer crisp medium raster sizes ('m' = 320px, 'x' = 800px, 's' = 100px)
  // within 200 KB before falling back to tiny inline PhotoStrippedSize.
  const preferredOrder = ["m", "s", "x", "y"];
  for (const typeCode of preferredOrder) {
    const match = valid.find((t) => {
      if (t.type !== typeCode) return false;
      const byteSize = getThumbByteSize(t);
      return byteSize === null || byteSize <= 200 * 1024;
    });
    if (match) return match;
  }

  // Prefer any non-stripped raster thumb under 200 KB (including PhotoSizeProgressive).
  const smallRaster = valid.find((t) => {
    if (getThumbClassName(t) === "PhotoStrippedSize") return false;
    const byteSize = getThumbByteSize(t);
    return byteSize !== null && byteSize > 0 && byteSize <= 200 * 1024;
  });
  if (smallRaster) return smallRaster;

  // Fall back cleanly to inline stripped thumb (tiny JPEG rendered with 0 extra RPCs).
  return valid[0] ?? null;
}

function scaleDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDim: number = THUMB_MAX_DIMENSION
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: maxDim, height: maxDim };
  }
  const ratio = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  };
}

async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.76
): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality);
    } catch {
      resolve(null);
    }
  });
  if (!blob || blob.size === 0) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

async function renderImageBlobToThumbBytes(blob: Blob): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return null;

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, {
        resizeWidth: THUMB_MAX_DIMENSION,
        resizeQuality: "low",
      });
      try {
        const { width, height } = scaleDimensions(bitmap.width, bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(bitmap, 0, 0, width, height);
        return await canvasToJpegBytes(canvas);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image thumb load failed"));
      el.src = url;
    });
    const { width, height } = scaleDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    return await canvasToJpegBytes(canvas);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Waits for a seek to finish, or gives up after `timeoutMs` so a broken file cannot hang the queue. */
function seekVideo(video: HTMLVideoElement, time: number, timeoutMs = 2500): Promise<void> {
  return new Promise<void>((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.01 && video.readyState >= 2) {
      resolve();
      return;
    }
    const done = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve();
    };
    const timer = window.setTimeout(done, timeoutMs);
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}

/**
 * Renders a representative frame from a local video blob. Samples a few points (skipping the
 * black or fade-in opening), keeps the brightest one and returns null when every sample is black,
 * so callers show a designed fallback instead of a black rectangle.
 */
async function renderVideoFileToThumbBytes(file: Blob): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(file);
  try {
    return await renderVideoUrlToThumbBytes(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface FrameLimits {
  loadTimeoutMs: number;
  seekTimeoutMs: number;
  /** Every further moment has to be downloaded, so the first clear picture is taken. */
  isStream: boolean;
}

const LOCAL_FRAME_LIMITS: FrameLimits = { loadTimeoutMs: 6000, seekTimeoutMs: 2500, isStream: false };
const STREAM_FRAME_LIMITS: FrameLimits = { loadTimeoutMs: 20_000, seekTimeoutMs: 12_000, isStream: true };

async function renderVideoUrlToThumbBytes(
  url: string,
  limits: FrameLimits = LOCAL_FRAME_LIMITS
): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return null;
  const video = document.createElement("video");
  // Without this the page may not read back the frame of a stream.
  if (!url.startsWith("blob:")) video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  // "metadata" keeps a stream from loading ahead. Only the moment of the picture is needed.
  video.preload = url.startsWith("blob:") ? "auto" : "metadata";

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error("video thumb timeout"));
      }, limits.loadTimeoutMs);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("video thumb decode failed"));
      };
      video.src = url;
    });

    if (video.videoWidth <= 0 || video.videoHeight <= 0) {
      return null;
    }
    const { width, height } = scaleDimensions(video.videoWidth, video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    const candidates = limits.isStream ? streamSeekCandidates(video.duration) : videoSeekCandidates(video.duration);
    const lumas: number[] = [];
    const canvases: HTMLCanvasElement[] = [];
    for (const time of candidates) {
      if (time > 0) await seekVideo(video, time, limits.seekTimeoutMs);
      ctx.drawImage(video, 0, 0, width, height);
      const luma = meanLuminance(ctx.getImageData(0, 0, width, height).data, 8);
      lumas.push(luma);
      const copy = document.createElement("canvas");
      copy.width = width;
      copy.height = height;
      copy.getContext("2d")?.drawImage(canvas, 0, 0);
      canvases.push(copy);
      if (limits.isStream && luma >= BLACK_FRAME_MEAN_LUMA) break;
    }

    const best = pickBestFrameIndex(lumas);
    if (best === null) return null;
    return await canvasToJpegBytes(canvases[best]);
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

/**
 * Makes a preview for a video without one in Telegram, for example a large file sent as a document.
 * Reads only the parts that the player needs for one frame. The parts stay in the cache, so opening
 * the video afterwards starts faster.
 */
async function renderStreamToThumbBytes(file: TeleFile): Promise<Uint8Array | null> {
  await whenPlaybackIdle();
  let endEarly = () => {};
  const ended = new Promise<null>((resolve) => {
    endEarly = () => resolve(null);
  });
  const stream = await openMediaStream(file, {
    readAhead: STREAM_THUMB_READ_AHEAD,
    maxParts: STREAM_THUMB_MAX_PARTS,
    onStatus: (status) => {
      if (status === "limit" || status === "failed") endEarly();
    },
  });
  try {
    const bytes = await Promise.race([renderVideoUrlToThumbBytes(stream.url, STREAM_FRAME_LIMITS), ended]);
    if (!bytes && (stream.status === "stalled" || stream.status === "failed")) {
      throw new Error("The connection failed");
    }
    return bytes;
  } finally {
    await stream.close();
  }
}

/** True for a video of any size whose preview can be made from a stream. */
function canMakeThumbFromStream(file: TeleFile): boolean {
  if (!isThumbnailEligible(file) || !canStreamMedia(file)) return false;
  const ext = getFileExtension(file.name);
  return BROWSER_THUMB_VIDEO_EXTS.has(ext) || ext === "mkv" || /^video\/(mp4|webm|quicktime|x-m4v)$/.test((file.mime || "").toLowerCase());
}

/**
 * Generates a compact JPEG preview thumbnail (`<= 320px`) for newly uploaded
 * images or browser-playable videos. Never throws — returns `null` cleanly
 * for unsupported codecs or oversized files so uploads never block.
 */
export async function generateUploadThumbnail(
  file: Blob,
  fileName: string,
  mime: string
): Promise<Uint8Array | null> {
  if (file.size <= 0 || file.size > UPLOAD_THUMB_MAX_BYTES) return null;
  const ext = getFileExtension(fileName);
  const mimeLower = (mime || "").toLowerCase();

  if (
    BROWSER_THUMB_IMAGE_EXTS.has(ext) ||
    (mimeLower.startsWith("image/") &&
      mimeLower !== "image/svg+xml" &&
      !UNRENDERABLE_IMAGE_EXTS.has(ext) &&
      ext !== "heic" &&
      ext !== "heif")
  ) {
    return renderImageBlobToThumbBytes(file);
  }

  if (
    BROWSER_THUMB_VIDEO_EXTS.has(ext) ||
    mimeLower === "video/mp4" ||
    mimeLower === "video/webm" ||
    mimeLower === "video/quicktime"
  ) {
    return renderVideoFileToThumbBytes(file);
  }

  return null;
}

// Runtime session cache (`channelId:messageId` -> asset:// or blob: URL, or `null` if confirmed missing).
const thumbMemoryCache = new Map<string, string | null>();
const createdBlobUrls = new Set<string>();
/** When a thumbnail last failed for a reason that can pass, such as a lost connection. */
const thumbFailedAt = new Map<string, number>();
/** How often the picture of a file could not be displayed. */
const brokenImages = new Map<string, number>();

/** Cards that wait for a thumbnail. One download serves all of them. */
interface ThumbWaiter {
  fileId: string;
  onResolved: (fileId: string, url: string) => void;
}
const thumbWaiters = new Map<string, Set<ThumbWaiter>>();
/** Files whose thumbnail is being fetched right now. */
const activeThumbKeys = new Set<string>();
/** Increased on logout, so results for the previous account are dropped. */
let thumbGeneration = 0;

function thumbCacheKey(channelId: string, messageId: number): string {
  return `${channelId}:${messageId}`;
}

export function getCachedThumbnailUrl(
  file: Pick<TeleFile, "channelId" | "messageId" | "thumbnailUrl">
): string | undefined {
  if (file.thumbnailUrl) return file.thumbnailUrl;
  if (!file.messageId) return undefined;
  const cached = thumbMemoryCache.get(thumbCacheKey(file.channelId, file.messageId));
  return cached ?? undefined;
}

export function clearThumbnailMemoryCache(): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    for (const url of createdBlobUrls) {
      URL.revokeObjectURL(url);
    }
  }
  thumbGeneration += 1;
  createdBlobUrls.clear();
  thumbMemoryCache.clear();
  thumbFailedAt.clear();
  brokenImages.clear();
  thumbWaiters.clear();
  activeThumbKeys.clear();
}

/**
 * Call this when a thumbnail image could not be displayed, for example because the system removed the
 * cached file. The next request fetches it again. Returns false when it is not worth another try.
 */
export function invalidateThumbnailCache(
  file: Pick<TeleFile, "channelId" | "messageId">
): boolean {
  if (!file.messageId) return false;
  const key = thumbCacheKey(file.channelId, file.messageId);
  const failures = (brokenImages.get(key) ?? 0) + 1;
  brokenImages.set(key, failures);
  if (failures > MAX_BROKEN_IMAGES) {
    thumbMemoryCache.set(key, null);
    return false;
  }
  thumbMemoryCache.delete(key);
  return true;
}

/** The address changes after a failure. Otherwise the browser would show its remembered error. */
function cachedFileUrl(key: string, path: string): string {
  const failures = brokenImages.get(key) ?? 0;
  return failures > 0 ? `${convertFileSrc(path)}?retry=${failures}` : convertFileSrc(path);
}

async function renderPdfBytesToThumbBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const pdfjs = (window as any).pdfjsLib;
  if (!pdfjs) return null;
  let doc: any = null;
  let page: any = null;
  try {
    if (!pdfjs.GlobalWorkerOptions?.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.js";
    }
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const loadTask = pdfjs.getDocument({
      data: copy,
      disableRange: true,
      disableStream: true,
      disableAutoFetch: true,
      isEvalSupported: false,
    });
    doc = await loadTask.promise;
    page = await doc.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(1.5, THUMB_MAX_DIMENSION / Math.max(baseVp.width || 1, baseVp.height || 1));
    const vp = page.getViewport({ scale: Math.max(0.2, scale) });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return await canvasToJpegBytes(canvas);
  } catch {
    return null;
  } finally {
    try {
      page?.cleanup?.();
    } catch {
      // ignore cleanup errors
    }
    try {
      await doc?.destroy?.();
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Persists raw JPEG thumbnail bytes to Tauri `preview_cache` (or an in-memory
 * Blob URL in browser mode) and updates the session cache immediately.
 */
export async function seedThumbnailCache(
  channelId: string,
  messageId: number,
  bytes: Uint8Array
): Promise<string | null> {
  if (!messageId || messageId <= 0 || !isValidRasterImageBytes(bytes)) return null;
  const key = thumbCacheKey(channelId, messageId);

  if (isTauriRuntime()) {
    try {
      const targetPath = await invoke<string>("get_preview_cache_path", {
        fileName: thumbnailCacheFilename(channelId, messageId),
      });
      await writeDownloadChunk(targetPath, bytes, false);
      await finalizeDownloadFile(targetPath);
      const url = cachedFileUrl(key, targetPath);
      thumbMemoryCache.set(key, url);
      return url;
    } catch {
      // Fallback to in-memory Blob URL below if cache write fails
    }
  }

  if (typeof URL !== "undefined" && typeof Blob !== "undefined") {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: "image/jpeg" }));
    createdBlobUrls.add(url);
    thumbMemoryCache.set(key, url);
    return url;
  }

  return null;
}

// Shared bounded concurrency runner for legacy image downscaling fallbacks.
let activeLegacyWorkers = 0;
const legacyQueue: Array<() => Promise<void>> = [];

function enqueueLegacyThumbWork(task: () => Promise<void>): void {
  legacyQueue.push(task);
  drainLegacyQueue();
}

function drainLegacyQueue(): void {
  while (activeLegacyWorkers < LEGACY_THUMB_CONCURRENCY && legacyQueue.length > 0) {
    const next = legacyQueue.shift()!;
    activeLegacyWorkers++;
    void next().finally(() => {
      activeLegacyWorkers--;
      drainLegacyQueue();
    });
  }
}

async function resolveFromLocalDiskCache(file: TeleFile): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const key = thumbCacheKey(file.channelId, file.messageId);
  // The stored picture was just reported as broken, so a new one is needed.
  if (brokenImages.has(key)) return null;
  try {
    const thumbPath = await invoke<string | null>("check_preview_cache", {
      fileName: thumbnailCacheFilename(file.channelId, file.messageId),
    });
    if (thumbPath) {
      return convertFileSrc(thumbPath);
    }

    // Reuse full cached raster image if user previously previewed it cleanly.
    const ext = getFileExtension(file.name);
    if (BROWSER_THUMB_IMAGE_EXTS.has(ext) && file.size > 0 && file.size <= 15 * 1024 * 1024) {
      const previewPath = await invoke<string | null>("check_preview_cache", {
        fileName: legacyPreviewCacheFilename(file.name, file.messageId),
        expectedSize: file.size,
      });
      if (previewPath) {
        return convertFileSrc(previewPath);
      }
    }
  } catch {
    // Ignore local cache lookup errors cleanly
  }
  return null;
}

function toUint8Array(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (typeof raw === "string") return null;
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return null;
}

/** Stores the result and shows it on every card that waits for it. `null` means there is none. */
function finishThumb(key: string, url: string | null): void {
  thumbMemoryCache.set(key, url);
  thumbFailedAt.delete(key);
  settleWaiters(key, url ?? "");
}

/** Ends an attempt that may succeed later. Nothing is remembered as missing. */
function postponeThumb(key: string): void {
  thumbFailedAt.set(key, Date.now());
  settleWaiters(key, "");
}

/** True when a thumbnail failed because of the connection and enough time has passed to try again. */
export function hasThumbnailsToRetry(): boolean {
  const now = Date.now();
  return [...thumbFailedAt.values()].some((at) => now - at >= THUMB_RETRY_AFTER_MS);
}

function settleWaiters(key: string, url: string): void {
  const waiters = thumbWaiters.get(key);
  thumbWaiters.delete(key);
  // "" tells the card that the request ended without an image (designed fallback).
  waiters?.forEach(({ fileId, onResolved }) => onResolved(fileId, url));
}

/** False once every card that asked for it was scrolled away. Its download is then not started. */
function isWanted(key: string): boolean {
  return (thumbWaiters.get(key)?.size ?? 0) > 0;
}

/** Creates the preview on this device from the file itself. */
async function generateThumbBytes(client: any, msg: any, file: TeleFile): Promise<Uint8Array | null> {
  const isSingleMessage = !file.segments || file.segments.length <= 1;
  if (!(isSingleMessage && isLegacyRasterThumbCandidate(file)) && canMakeThumbFromStream(file)) {
    return renderStreamToThumbBytes(file);
  }
  const kind = !isSingleMessage
    ? null
    : isLegacyRasterThumbCandidate(file)
      ? "image"
      : isLegacyVideoThumbCandidate(file)
        ? "video"
        : isPdfThumbCandidate(file)
          ? "pdf"
          : null;
  if (!kind) return null;

  const bytes = toUint8Array(await client.downloadMedia(msg, {}));
  if (!bytes || bytes.length === 0) return null;
  if (kind === "pdf") return renderPdfBytesToThumbBytes(bytes);
  const copy = new Uint8Array(bytes);
  if (kind === "video") {
    return renderVideoFileToThumbBytes(new Blob([copy.buffer], { type: getMediaMimeType(file.name, file.mime, "video") }));
  }
  const small = await renderImageBlobToThumbBytes(new Blob([copy.buffer], { type: file.mime || "image/jpeg" }));
  if (small) return small;
  return bytes.length <= 150 * 1024 && isValidRasterImageBytes(bytes) ? bytes : null;
}

/** The compact preview that Telegram stores with the message, or null. */
async function downloadTelegramThumb(client: any, msg: any, file: TeleFile): Promise<Uint8Array | null> {
  const thumb = pickBestTelegramThumb(msg.media);
  if (!thumb) return null;
  // A tiny blurred preview is skipped when the image itself is small enough to scale down.
  if (
    getThumbClassName(thumb) === "PhotoStrippedSize" &&
    (!file.segments || file.segments.length <= 1) &&
    isLegacyRasterThumbCandidate(file)
  ) {
    return null;
  }
  // Pass `.type` string so GramJS matches `PhotoSizeProgressive` too.
  const thumbParam = typeof thumb.type === "string" && thumb.type ? thumb.type : thumb;
  const bytes = toUint8Array(await client.downloadMedia(msg, { thumb: thumbParam } as any));
  return isValidRasterImageBytes(bytes) ? bytes : null;
}

/** Runs `work` for every item, a few at a time. */
async function forEachLimited<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

async function fetchThumb(client: any, msg: any, file: TeleFile, isCurrent: () => boolean): Promise<void> {
  const key = thumbCacheKey(file.channelId, file.messageId);
  const store = async (bytes: Uint8Array) => {
    if (isCurrent()) finishThumb(key, await seedThumbnailCache(file.channelId, file.messageId, bytes));
  };
  if (!msg?.media) {
    finishThumb(key, null);
    return;
  }
  try {
    const bytes = await downloadTelegramThumb(client, msg, file);
    // Stored even when the card was scrolled away meanwhile, so it is not downloaded twice.
    if (bytes) return await store(bytes);
  } catch (error) {
    logger.warn(`[thumbnails] Telegram preview failed for ${file.name}:`, error);
    if (isConnectionError(error)) {
      if (isCurrent()) postponeThumb(key);
      return;
    }
  }
  await new Promise<void>((done) => {
    enqueueLegacyThumbWork(async () => {
      try {
        // Downloading a whole file for a card that is gone would be a waste.
        if (!isCurrent() || !isWanted(key)) return;
        const bytes = await generateThumbBytes(client, msg, file);
        if (bytes) await store(bytes);
        else if (isCurrent()) finishThumb(key, null);
      } catch (error) {
        logger.warn(`[thumbnails] Could not make a preview for ${file.name}:`, error);
        if (isCurrent()) postponeThumb(key);
      } finally {
        done();
      }
    });
  });
}

/** Fetches the thumbnails of one channel. Messages are looked up in groups to save requests. */
async function fetchChannelThumbs(channelId: string, files: TeleFile[], isCurrent: () => boolean): Promise<void> {
  const client: any = getClient();
  if (!client.connected) await client.connect();
  const peer = await client.getInputEntity(canonicalChannelId(channelId));

  for (let offset = 0; offset < files.length && isCurrent(); offset += THUMB_BATCH_SIZE) {
    const slice = files
      .slice(offset, offset + THUMB_BATCH_SIZE)
      .filter((f) => isWanted(thumbCacheKey(f.channelId, f.messageId)));
    if (slice.length === 0) continue;
    const messages: any[] = await client.getMessages(peer, { ids: slice.map((f) => f.messageId) });
    // Matched by message id: Telegram may leave out deleted messages, which would shift the order.
    const byId = new Map<number, any>();
    for (const msg of messages) if (msg?.id) byId.set(Number(msg.id), msg);
    await forEachLimited(slice, THUMB_DOWNLOAD_CONCURRENCY, async (file) => {
      const key = thumbCacheKey(file.channelId, file.messageId);
      if (!isCurrent()) return;
      try {
        await fetchThumb(client, byId.get(Number(file.messageId)), file, isCurrent);
      } finally {
        if (isCurrent()) activeThumbKeys.delete(key);
      }
    });
  }
}

/**
 * Resolves thumbnails for the visible grid items:
 * 1. Reuses pictures in memory and in `$APPLOCALDATA/preview_cache` without any network request.
 * 2. Looks up Telegram messages in groups and downloads the compact preview stored with them.
 * 3. Makes a preview from the file itself when Telegram has none.
 *
 * The returned function says that these cards no longer need the result. A download that already runs
 * is finished and kept for later. One that is still waiting is dropped.
 */
export function requestFileThumbnails(
  files: TeleFile[],
  onResolved: (fileId: string, url: string) => void
): () => void {
  const mine: Array<[key: string, waiter: ThumbWaiter]> = [];
  const toStart: TeleFile[] = [];

  for (const file of files) {
    if (!isThumbnailEligible(file)) continue;
    const key = thumbCacheKey(file.channelId, file.messageId);
    if (thumbMemoryCache.has(key)) {
      onResolved(file.id, thumbMemoryCache.get(key) || "");
      continue;
    }
    if (Date.now() - (thumbFailedAt.get(key) ?? -Infinity) < THUMB_RETRY_AFTER_MS) {
      onResolved(file.id, "");
      continue;
    }
    const waiter = { fileId: file.id, onResolved };
    const waiters = thumbWaiters.get(key) ?? new Set<ThumbWaiter>();
    waiters.add(waiter);
    thumbWaiters.set(key, waiters);
    mine.push([key, waiter]);
    if (!activeThumbKeys.has(key)) {
      activeThumbKeys.add(key);
      toStart.push(file);
    }
  }

  const generation = thumbGeneration;
  const isCurrent = () => generation === thumbGeneration;
  if (toStart.length > 0) void startThumbs(toStart, isCurrent);

  return () => {
    for (const [key, waiter] of mine) {
      const waiters = thumbWaiters.get(key);
      waiters?.delete(waiter);
      if (waiters?.size === 0) thumbWaiters.delete(key);
    }
  };
}

async function startThumbs(files: TeleFile[], isCurrent: () => boolean): Promise<void> {
  const byChannel = new Map<string, TeleFile[]>();
  await Promise.all(
    files.map(async (file) => {
      const key = thumbCacheKey(file.channelId, file.messageId);
      const localUrl = await resolveFromLocalDiskCache(file);
      if (!isCurrent()) return;
      if (localUrl) {
        activeThumbKeys.delete(key);
        finishThumb(key, localUrl);
        return;
      }
      byChannel.set(file.channelId, [...(byChannel.get(file.channelId) ?? []), file]);
    })
  );
  for (const [channelId, channelFiles] of byChannel) {
    try {
      await fetchChannelThumbs(channelId, channelFiles, isCurrent);
    } catch (error) {
      logger.warn("[thumbnails] Could not look up messages:", error);
      if (!isCurrent()) return;
      for (const file of channelFiles) {
        const key = thumbCacheKey(file.channelId, file.messageId);
        if (activeThumbKeys.has(key)) postponeThumb(key);
      }
    } finally {
      if (isCurrent()) {
        for (const file of channelFiles) activeThumbKeys.delete(thumbCacheKey(file.channelId, file.messageId));
      }
    }
  }
}
