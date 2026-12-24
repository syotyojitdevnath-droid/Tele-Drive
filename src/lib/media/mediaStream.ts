/**
 * Plays Telegram videos while they download. The player reads from the native `tdstream` protocol
 * (`src-tauri/src/media_stream.rs`), which asks here for the parts it needs. This file fetches them
 * from Telegram, because the Telegram session lives in the page.
 */
import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";
import { logger } from "@/lib/logger";
import { getMediaMimeType } from "@/lib/files/fileUtils";
import { isTauriRuntime } from "@/lib/runtime/bridge";
import { uint8ToBase64 } from "@/lib/storage/downloadStreamWriter";
import { getClient } from "@/lib/telegram/client";
import { resolveDownloadSegments } from "@/lib/telegram/downloader";
import { iteratePipelinedDownloadParts } from "@/lib/telegram/pipelinedDownload";
import type { TeleFile } from "@/lib/types";
import { ChunkFeeder, findDistantMp4Index, type Demand, type FeederStatus } from "./chunkFeeder";

const PROTOCOL = "tdstream";

export interface MediaStream {
  /** Address for a `<video>` element. */
  url: string;
  readonly status: FeederStatus;
  /** False when the player never received data, so an error says nothing about the format. */
  reachedPlayer: () => Promise<boolean>;
  close: () => Promise<void>;
}

export interface MediaStreamOptions {
  onStatus?: (status: FeederStatus) => void;
  signal?: AbortSignal;
  readAhead?: number;
  maxParts?: number;
}

/** The name under which a complete copy of the file is cached. Shared with the preview. */
export function previewCacheKey(file: Pick<TeleFile, "id" | "name">, fallback = "preview.bin"): string {
  return `${file.id}_${file.name.replace(/[/\\?%*:|"<>]/g, "_").trim() || fallback}`;
}

/**
 * True when this file can be played while it downloads. That needs a Chromium based WebView
 * (Android and Windows). Others keep the full download, as do files encrypted by TeleDrive, which
 * can only be decrypted from the start.
 */
export function canStreamMedia(file: Pick<TeleFile, "enc" | "size" | "messageId">): boolean {
  return (
    isTauriRuntime() &&
    typeof navigator !== "undefined" &&
    /Chrome\/\d/.test(navigator.userAgent) &&
    !file.enc &&
    file.size > 0 &&
    file.messageId > 0
  );
}

type Resolved = Awaited<ReturnType<typeof resolveDownloadSegments>>;

/** Finding a message costs a round trip, so reopening a video soon after reuses the last answer. */
const RESOLVED_TTL_MS = 20 * 60 * 1000;
const RESOLVED_MAX = 60;
const resolvedFiles = new Map<string, { at: number; value: Resolved }>();

export function forgetResolvedMedia(): void {
  resolvedFiles.clear();
}

async function resolveFile(file: TeleFile): Promise<Resolved> {
  const key = `${file.channelId}:${file.messageId}`;
  const known = resolvedFiles.get(key);
  if (known && Date.now() - known.at < RESOLVED_TTL_MS) return known.value;
  const value = await resolveDownloadSegments(file.channelId, file.messageId, { segments: file.segments });
  resolvedFiles.delete(key);
  resolvedFiles.set(key, { at: Date.now(), value });
  if (resolvedFiles.size > RESOLVED_MAX) resolvedFiles.delete(resolvedFiles.keys().next().value!);
  return value;
}

/** Downloads the bytes from `start` to `end` (inclusive), also across the parts of a split upload. */
export async function fetchRange(
  source: Resolved,
  start: number,
  end: number,
  requestSize: number,
  signal: AbortSignal
): Promise<Uint8Array> {
  const out = new Uint8Array(end - start + 1);
  let filled = 0;
  let segmentStart = 0;
  for (const segment of source.segments) {
    const from = Math.max(start, segmentStart);
    const to = Math.min(end, segmentStart + segment.size - 1);
    if (from <= to) {
      const pieces = iteratePipelinedDownloadParts({
        client: getClient(),
        media: segment.media,
        peer: source.peer,
        messageId: segment.messageId,
        fileSize: segment.size,
        startOffset: from - segmentStart,
        endOffset: to - segmentStart,
        requestSize,
        concurrency: 1,
        signal,
        onMediaRefreshed: (media) => {
          segment.media = media;
        },
      });
      for await (const piece of pieces) {
        if (filled + piece.length > out.length) throw new Error("Telegram sent more data than requested");
        out.set(piece, filled);
        filled += piece.length;
      }
    }
    segmentStart += segment.size;
  }
  if (filled !== out.length) throw new Error(`Telegram sent ${filled} of ${out.length} bytes`);
  return out;
}

/** True when Telegram could not be reached, so trying again later can help. */
export function isConnectionError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const e = error as { errorMessage?: string; message?: string } | undefined;
  return /network|disconnect|not connected|connection|socket|timed? ?out|failed to fetch/i.test(
    `${e?.errorMessage ?? ""} ${e?.message ?? error}`
  );
}

/** Errors where asking again gives the same answer. */
function isPermanent(error: unknown): boolean {
  const e = error as { errorMessage?: string; message?: string } | undefined;
  const text = `${e?.errorMessage ?? ""} ${e?.message ?? error}`;
  return /MSG_ID_INVALID|MESSAGE_ID_INVALID|LOCATION_INVALID|CHANNEL_(PRIVATE|INVALID)|AUTH_KEY_UNREGISTERED|SESSION_REVOKED|CDN file redirects|video was closed|No space left/i.test(
    text
  );
}

let playing = 0;
let idleWaiters: Array<() => void> = [];

/** Resolves when no video is open. Preview pictures wait, so that they do not slow down playback. */
export function whenPlaybackIdle(): Promise<void> {
  return playing === 0 ? Promise.resolve() : new Promise((resolve) => idleWaiters.push(resolve));
}

/** Marks a video as open. The returned function ends that and can be called more than once. */
export function markPlayback(): () => void {
  let active = true;
  playing += 1;
  return () => {
    if (!active) return;
    active = false;
    playing -= 1;
    if (playing > 0) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    waiters.forEach((resolve) => resolve());
  };
}

export async function openMediaStream(file: TeleFile, options: MediaStreamOptions = {}): Promise<MediaStream> {
  const source = await resolveFile(file);
  if (options.signal?.aborted) throw new DOMException("Closed", "AbortError");
  const size = source.segments.reduce((sum, segment) => sum + segment.size, 0);

  let status: FeederStatus = "ok";
  let id = "";
  let chunkSize = 0;
  const load = async (part: number, signal: AbortSignal) => {
    const start = part * chunkSize;
    const end = Math.min(size, start + chunkSize) - 1;
    const bytes = await fetchRange(source, start, end, chunkSize, signal);
    if (signal.aborted) return;
    if (part === 0) {
      const index = findDistantMp4Index(bytes, size);
      if (index !== null) feeder.demand({ waiting: Math.floor(index / chunkSize), missing: [] });
    }
    await invoke("media_stream_put", { id, part, dataB64: uint8ToBase64(bytes) });
  };
  const feeder = new ChunkFeeder({
    load,
    readAhead: options.readAhead,
    maxParts: options.maxParts,
    isFatal: isPermanent,
    onStatus: (next, error) => {
      status = next;
      if (next !== "ok") logger.warn(`[mediaStream] ${next}: ${file.name}`, error);
      options.onStatus?.(next);
    },
  });

  // Requests can arrive before `invoke` returns the id.
  let early: Demand | null = null;
  const onDemand = new Channel<Demand>((demand) => {
    if (id) feeder.demand(demand);
    else early = demand;
  });
  const opened = await invoke<{ id: string; chunkSize: number }>("media_stream_open", {
    fileName: previewCacheKey(file),
    size,
    mime: getMediaMimeType(file.name, file.mime, "video"),
    onDemand,
  });
  id = opened.id;
  chunkSize = opened.chunkSize;
  if (early) feeder.demand(early);

  let closing: Promise<void> | null = null;
  const close = () => {
    closing ??= (async () => {
      options.signal?.removeEventListener("abort", close);
      feeder.close();
      await invoke("media_stream_close", { id }).catch((error) =>
        logger.warn("[mediaStream] Closing failed:", error)
      );
      await invoke("cleanup_preview_cache", {}).catch(() => {});
    })();
    return closing;
  };
  if (options.signal?.aborted) {
    await close();
    throw new DOMException("Closed", "AbortError");
  }
  options.signal?.addEventListener("abort", close, { once: true });

  return {
    url: convertFileSrc(id, PROTOCOL),
    get status() {
      return status;
    },
    reachedPlayer: () => invoke<boolean>("media_stream_served", { id }).catch(() => false),
    close,
  };
}
