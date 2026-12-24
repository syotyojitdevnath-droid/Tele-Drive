import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getMessages: vi.fn(),
  downloadMedia: vi.fn(),
  connected: true,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (p: string) => `asset://localhost${p}`,
  Channel: class {},
}));
vi.mock("../../telegram/client", () => ({
  getClient: () => ({
    connected: h.connected,
    connect: vi.fn(),
    getInputEntity: async () => ({}),
    getMessages: h.getMessages,
    downloadMedia: h.downloadMedia,
  }),
}));

import {
  clearThumbnailMemoryCache,
  getCachedThumbnailUrl,
  hasThumbnailsToRetry,
  invalidateThumbnailCache,
  requestFileThumbnails,
} from "@/lib/files/thumbnails";
import type { TeleFile } from "@/lib/types";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0]);
const settle = () => new Promise((r) => setTimeout(r, 15));

/** 80 MB: far above the size up to which a whole video is downloaded for its preview. */
const video = (n: number, id = `f${n}`): TeleFile =>
  ({ id, channelId: "-1001", messageId: n, name: `clip${n}.mp4`, mime: "video/mp4", size: 80 * 1024 * 1024 }) as TeleFile;
const message = (id: number, thumbs: unknown[] = [{ className: "PhotoSize", type: "m", size: 9000 }]) => ({
  id,
  media: { document: { thumbs } },
});

beforeEach(() => {
  vi.clearAllMocks();
  clearThumbnailMemoryCache();
  h.getMessages.mockImplementation(async (_peer: unknown, { ids }: { ids: number[] }) => ids.map((id) => message(id)));
  h.downloadMedia.mockResolvedValue(JPEG);
});

describe("requestFileThumbnails", () => {
  it("keeps a thumbnail that arrives after its card was scrolled away", async () => {
    let release = () => {};
    h.downloadMedia.mockImplementationOnce(() => new Promise((r) => (release = () => r(JPEG))));
    const cancel = requestFileThumbnails([video(7)], vi.fn());
    await vi.waitFor(() => expect(h.downloadMedia).toHaveBeenCalled());
    cancel();
    release();
    await settle();

    const back = vi.fn();
    requestFileThumbnails([video(7)], back);
    expect(back).toHaveBeenCalledWith("f7", expect.stringMatching(/^blob:/));
    expect(h.downloadMedia).toHaveBeenCalledTimes(1);
  });

  it("serves a card that comes back while the download still runs", async () => {
    let release = () => {};
    h.downloadMedia.mockImplementationOnce(() => new Promise((r) => (release = () => r(JPEG))));
    const cancel = requestFileThumbnails([video(7)], vi.fn());
    await vi.waitFor(() => expect(h.downloadMedia).toHaveBeenCalled());
    cancel();
    const back = vi.fn();
    requestFileThumbnails([video(7)], back);
    release();
    await settle();
    expect(back).toHaveBeenCalledWith("f7", expect.stringMatching(/^blob:/));
    expect(h.downloadMedia).toHaveBeenCalledTimes(1);
  });

  it("matches pictures by message id, also when Telegram leaves out a message or changes the order", async () => {
    h.getMessages.mockResolvedValue([message(3), undefined, message(1)]);
    h.downloadMedia.mockImplementation(async (msg: { id: number }) => Uint8Array.from([...JPEG, msg.id]));
    const got = new Map<string, string>();
    requestFileThumbnails([video(1), video(2), video(3)], (id, url) => got.set(id, url));
    await settle();
    const lastByte = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer()).slice(-1)[0];
    expect(await lastByte(got.get("f1")!)).toBe(1);
    expect(await lastByte(got.get("f3")!)).toBe(3);
    expect(got.get("f2")).toBe("");
  });

  it("shows the same picture on two entries of one message with one download", async () => {
    const onResolved = vi.fn();
    requestFileThumbnails([video(5, "a"), video(5, "b")], onResolved);
    await settle();
    expect(onResolved.mock.calls.map(([id]) => id).sort()).toEqual(["a", "b"]);
    expect(h.downloadMedia).toHaveBeenCalledTimes(1);
  });

  it("does not remember a lost connection as a missing thumbnail", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    h.getMessages.mockRejectedValueOnce(new Error("Cannot send requests while disconnected"));
    const first = vi.fn();
    requestFileThumbnails([video(9)], first);
    await settle();
    expect(first).toHaveBeenCalledWith("f9", "");
    expect(hasThumbnailsToRetry()).toBe(false);

    vi.setSystemTime(Date.now() + 16_000);
    expect(hasThumbnailsToRetry()).toBe(true);
    const second = vi.fn();
    requestFileThumbnails([video(9)], second);
    await settle();
    expect(second).toHaveBeenCalledWith("f9", expect.stringMatching(/^blob:/));
    vi.useRealTimers();
  });

  it("fetches a picture again that could not be displayed, but not without end", async () => {
    const load = async () => {
      const onResolved = vi.fn();
      requestFileThumbnails([video(4)], onResolved);
      await settle();
      return onResolved.mock.calls[0][1] as string;
    };
    expect(await load()).toMatch(/^blob:/);
    expect(invalidateThumbnailCache(video(4))).toBe(true);
    expect(getCachedThumbnailUrl(video(4))).toBeUndefined();
    expect(await load()).toMatch(/^blob:/);
    expect(invalidateThumbnailCache(video(4))).toBe(true);
    expect(await load()).toMatch(/^blob:/);
    expect(invalidateThumbnailCache(video(4))).toBe(false);
    expect(await load()).toBe("");
    expect(h.downloadMedia).toHaveBeenCalledTimes(3);
  });

  it("drops results that belong to an account that was logged out", async () => {
    let release = () => {};
    h.downloadMedia.mockImplementationOnce(() => new Promise((r) => (release = () => r(JPEG))));
    const onResolved = vi.fn();
    requestFileThumbnails([video(2)], onResolved);
    await vi.waitFor(() => expect(h.downloadMedia).toHaveBeenCalled());
    clearThumbnailMemoryCache();
    release();
    await settle();
    expect(onResolved).not.toHaveBeenCalled();
    expect(getCachedThumbnailUrl(video(2))).toBeUndefined();
  });
});
