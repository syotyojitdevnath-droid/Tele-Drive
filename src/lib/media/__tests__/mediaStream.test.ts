import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  channels: [] as Array<(message: unknown) => void>,
  resolve: vi.fn(),
  parts: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: h.invoke,
  convertFileSrc: (id: string, protocol: string) => `http://${protocol}.localhost/${id}`,
  Channel: class {
    constructor(callback: (message: unknown) => void) {
      h.channels.push(callback);
    }
  },
}));
vi.mock("@/lib/telegram/client", () => ({ getClient: () => ({}) }));
vi.mock("@/lib/telegram/downloader", () => ({ resolveDownloadSegments: h.resolve }));
vi.mock("@/lib/telegram/pipelinedDownload", () => ({ iteratePipelinedDownloadParts: h.parts }));

import {
  canStreamMedia,
  fetchRange,
  forgetResolvedMedia,
  isConnectionError,
  markPlayback,
  openMediaStream,
  whenPlaybackIdle,
} from "@/lib/media/mediaStream";
import type { TeleFile } from "@/lib/types";

const CHUNK = 256 * 1024;
const signal = new AbortController().signal;
const file = { id: "a", name: "clip.mp4", mime: "video/mp4", size: 10, messageId: 5, channelId: "-1001" } as TeleFile;

/** Every byte tells its position, so a wrong offset is noticed. */
const byteAt = (segment: number, position: number) => (segment * 100 + position) % 251;

beforeEach(() => {
  vi.clearAllMocks();
  h.channels.length = 0;
  forgetResolvedMedia();
  h.parts.mockImplementation(async function* (o: any) {
    const out = Uint8Array.from({ length: o.endOffset - o.startOffset + 1 }, (_, i) => byteAt(o.messageId, o.startOffset + i));
    yield out.subarray(0, 3);
    yield out.subarray(3);
  });
  h.invoke.mockImplementation(async (cmd: string) => (cmd === "media_stream_open" ? { id: "s1", chunkSize: CHUNK } : null));
});

describe("fetchRange", () => {
  const source = { peer: {}, totalSize: 30, segments: [1, 2, 3].map((n) => ({ messageId: n, media: n, size: 10 })) };

  it("reads across the parts of a split upload", async () => {
    const bytes = await fetchRange(source, 7, 24, 4096, signal);
    const expected = [
      ...[7, 8, 9].map((p) => byteAt(1, p)),
      ...Array.from({ length: 10 }, (_, p) => byteAt(2, p)),
      ...[0, 1, 2, 3, 4].map((p) => byteAt(3, p)),
    ];
    expect([...bytes]).toEqual(expected);
  });

  it("rejects a short answer instead of storing damaged video data", async () => {
    h.parts.mockImplementation(async function* () {
      yield new Uint8Array(2);
    });
    await expect(fetchRange(source, 0, 9, 4096, signal)).rejects.toThrow("2 of 10 bytes");
  });

  it("keeps a renewed file reference for the next parts", async () => {
    h.parts.mockImplementation(async function* (o: any) {
      o.onMediaRefreshed?.("fresh");
      yield new Uint8Array(o.endOffset - o.startOffset + 1);
    });
    const own = { ...source, segments: [{ messageId: 1, media: "old" as any, size: 10 }] };
    await fetchRange(own, 0, 4, 4096, signal);
    await fetchRange(own, 5, 9, 4096, signal);
    expect(h.parts.mock.calls.map(([o]) => o.media)).toEqual(["old", "fresh"]);
  });
});

describe("openMediaStream", () => {
  const size = CHUNK * 2 + 50;
  beforeEach(() => h.resolve.mockResolvedValue({ peer: {}, segments: [{ messageId: 5, media: {}, size }], totalSize: size }));

  it("opens with the real size from Telegram and stores the parts the player asks for", async () => {
    const stream = await openMediaStream(file);
    expect(stream.url).toBe("http://tdstream.localhost/s1");
    expect(h.invoke).toHaveBeenCalledWith("media_stream_open", expect.objectContaining({ fileName: "a_clip.mp4", size }));
    h.channels[0]({ waiting: 2, missing: [2] });
    await vi.waitFor(() => expect(h.invoke).toHaveBeenCalledWith("media_stream_put", expect.objectContaining({ id: "s1", part: 2 })));
    expect(h.parts.mock.calls[0][0]).toMatchObject({ startOffset: CHUNK * 2, endOffset: size - 1 });
    await stream.close();
    expect(h.invoke).toHaveBeenCalledWith("media_stream_close", { id: "s1" });
  });

  it("handles a request that arrives before the stream has its id", async () => {
    h.invoke.mockImplementation(async (cmd: string) => {
      if (cmd !== "media_stream_open") return null;
      h.channels[0]({ waiting: 0, missing: [0] });
      return { id: "s1", chunkSize: CHUNK };
    });
    await openMediaStream(file);
    await vi.waitFor(() => expect(h.invoke).toHaveBeenCalledWith("media_stream_put", expect.objectContaining({ part: 0 })));
  });

  it("closes the native side when the viewer is closed, before and after opening", async () => {
    const early = new AbortController();
    h.invoke.mockImplementation(async (cmd: string) => {
      if (cmd !== "media_stream_open") return null;
      early.abort();
      return { id: "s1", chunkSize: CHUNK };
    });
    await expect(openMediaStream(file, { signal: early.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(h.invoke).toHaveBeenCalledWith("media_stream_close", { id: "s1" });
  });

  it("does not look up the message again when a video is reopened", async () => {
    await (await openMediaStream(file)).close();
    await (await openMediaStream(file)).close();
    expect(h.resolve).toHaveBeenCalledTimes(1);
  });
});

describe("rules", () => {
  it("streams only in Chromium based apps and never encrypted files", () => {
    const set = (ua: string, tauri: boolean) => {
      vi.stubGlobal("navigator", { userAgent: ua, onLine: true });
      vi.stubGlobal("window", tauri ? { __TAURI_INTERNALS__: {} } : {});
    };
    const android = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Version/4.0 Chrome/146.0.0.0 Mobile Safari/537.36";
    set(android, true);
    expect(canStreamMedia(file)).toBe(true);
    expect(canStreamMedia({ ...file, enc: { v: 1, s: "x", plainSize: 1 } })).toBe(false);
    expect(canStreamMedia({ ...file, size: 0 })).toBe(false);
    set(android, false);
    expect(canStreamMedia(file)).toBe(false);
    set("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Version/17.0 Safari/604.1", true);
    expect(canStreamMedia(file)).toBe(false);
    vi.unstubAllGlobals();
  });

  it("tells a lost connection from a missing file", () => {
    expect(isConnectionError(new Error("Cannot send requests while disconnected"))).toBe(true);
    expect(isConnectionError({ errorMessage: "TIMEOUT" })).toBe(true);
    expect(isConnectionError(new Error("Media not found"))).toBe(false);
  });

  it("lets preview pictures wait until every video is closed", async () => {
    const first = markPlayback();
    const second = markPlayback();
    let idle = false;
    void whenPlaybackIdle().then(() => (idle = true));
    first();
    first();
    await Promise.resolve();
    expect(idle).toBe(false);
    second();
    await Promise.resolve();
    expect(idle).toBe(true);
  });
});
