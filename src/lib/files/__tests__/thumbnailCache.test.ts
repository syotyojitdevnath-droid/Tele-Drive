import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (p: string) => `asset://localhost${p}`,
}));

vi.mock("../../storage/downloadStreamWriter", () => ({
  writeDownloadChunk: vi.fn(),
  finalizeDownloadFile: vi.fn(),
}));

vi.mock("../../telegram/client", () => ({
  getClient: () => ({
    connected: true,
    connect: vi.fn(),
    getInputEntity: vi.fn(),
    getMessages: vi.fn(),
    downloadMedia: vi.fn(),
  }),
}));

import {
  clearThumbnailMemoryCache,
  getCachedThumbnailUrl,
  invalidateThumbnailCache,
  seedThumbnailCache,
  thumbnailCacheFilename,
} from "@/lib/files/thumbnails";

type CacheFile = Parameters<typeof getCachedThumbnailUrl>[0];

const CHANNEL_A = "-1001111111111";
const CHANNEL_B = "-1002222222222";
// Only the JPEG signature is checked by isValidRasterImageBytes, so a short header is a valid thumbnail.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);

function file(channelId: string, messageId: number, thumbnailUrl?: string): CacheFile {
  return { channelId, messageId, thumbnailUrl } as CacheFile;
}

describe("thumbnail cache filenames", () => {
  it("keep channel and message identity apart", () => {
    const names = new Set([
      thumbnailCacheFilename(CHANNEL_A, 7),
      thumbnailCacheFilename(CHANNEL_A, 8),
      thumbnailCacheFilename(CHANNEL_B, 7),
    ]);
    expect(names.size).toBe(3);
  });

  it("stay the same for the same channel and message, so the cache survives restarts", () => {
    expect(thumbnailCacheFilename(CHANNEL_A, 7)).toBe(thumbnailCacheFilename(CHANNEL_A, 7));
  });

  it("cannot carry path separators or traversal segments", () => {
    const name = thumbnailCacheFilename("../../etc/passwd", 1);
    expect(name).not.toMatch(/[/\\]/);
    expect(name).not.toContain("..");
    expect(name.endsWith(".jpg")).toBe(true);
  });
});

describe("thumbnail memory cache", () => {
  beforeEach(() => {
    clearThumbnailMemoryCache();
  });

  it("misses until a valid thumbnail is stored, then hits", async () => {
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBeUndefined();
    const url = await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    expect(url).toMatch(/^blob:/);
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBe(url);
  });

  it("never hands one file's thumbnail to another channel or another message", async () => {
    await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    expect(getCachedThumbnailUrl(file(CHANNEL_B, 7))).toBeUndefined();
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 8))).toBeUndefined();
  });

  it("drops a thumbnail when it is invalidated, so the next request misses and a new one can replace it", async () => {
    await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    invalidateThumbnailCache(file(CHANNEL_A, 7));
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBeUndefined();

    const replaced = await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBe(replaced);
  });

  it("prefers a thumbnail URL the file already carries", async () => {
    await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7, "asset://own.jpg"))).toBe("asset://own.jpg");
  });

  it("rejects bytes that are not an image and message ids that are not positive", async () => {
    const html = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c]); // "<html"
    expect(await seedThumbnailCache(CHANNEL_A, 7, html)).toBeNull();
    expect(await seedThumbnailCache(CHANNEL_A, 0, JPEG)).toBeNull();
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBeUndefined();
  });

  it("empties every entry when the memory cache is cleared", async () => {
    await seedThumbnailCache(CHANNEL_A, 7, JPEG);
    clearThumbnailMemoryCache();
    expect(getCachedThumbnailUrl(file(CHANNEL_A, 7))).toBeUndefined();
  });
});
