import { invoke } from "@tauri-apps/api/core";
import { logger } from "@/lib/logger";
import { getFileExtension, getMediaMimeType, VIDEO_EXTS, AUDIO_EXTS } from "@/lib/files/fileUtils";
import { previewCacheKey } from "@/lib/media/mediaStream";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { getOfflineFilePath, isCachedOffline, readOfflineCache } from "@/lib/storage/offlineStorage";
import { saveBinaryFile } from "@/lib/storage/safeFileWriter";
import { streamFileToLocalPath } from "@/lib/telegram/downloader";
import type { TeleFile } from "@/lib/types";

export interface OpenInSystemAppOptions {
  /** A complete copy that is already open in the preview. */
  knownPath?: string | null;
  /** Content that is newer than the stored file. It is written out first. */
  bytes?: Uint8Array | null;
  /** Called only when the file has to be downloaded. */
  onProgress?: (percent: number) => void;
}

function mimeForOtherApps(file: TeleFile): string {
  const ext = getFileExtension(file.name);
  const mime = (file.mime || "").toLowerCase();
  if (mime.startsWith("video/") || VIDEO_EXTS.has(ext)) return getMediaMimeType(file.name, file.mime, "video");
  if (mime.startsWith("audio/") || AUDIO_EXTS.has(ext)) return getMediaMimeType(file.name, file.mime, "audio");
  return mime && mime !== "application/octet-stream" ? mime : "*/*";
}

/**
 * Opens a file in the default app of the device and downloads it first if needed. The copy goes to
 * the preview cache, which has a size limit, so these copies do not pile up.
 */
export async function openInSystemApp(file: TeleFile, options: OpenInSystemAppOptions = {}): Promise<void> {
  const path = await localCopy(file, options);
  if (hasAndroidBridge()) {
    await androidBridge.openFile(path, mimeForOtherApps(file));
    return;
  }
  try {
    const { openPath } = await import("@tauri-apps/plugin-opener");
    await openPath(path);
  } catch (error) {
    logger.warn("plugin-opener failed, invoking native open_file_in_system_viewer:", error);
    await invoke("open_file_in_system_viewer", { path });
  }
}

async function localCopy(file: TeleFile, options: OpenInSystemAppOptions): Promise<string> {
  const fileName = previewCacheKey(file, "document.bin");
  const size = file.enc?.plainSize ?? file.size;
  const target = () => invoke<string>("get_preview_cache_path", { fileName });

  if (options.bytes) {
    const path = await target();
    await saveBinaryFile(path, options.bytes);
    return path;
  }
  // Computers choose the app by file extension, which offline copies do not have. Android gets the type.
  const extension = getFileExtension(file.name);
  const hasExtension = (path: string) => !extension || path.toLowerCase().endsWith(`.${extension}`);
  if (options.knownPath && (hasAndroidBridge() || hasExtension(options.knownPath))) return options.knownPath;

  const cached = await invoke<string | null>("check_preview_cache", {
    fileName,
    expectedSize: size > 0 ? size : null,
  }).catch(() => null);
  if (cached) return cached;

  if (file.offline && (await isCachedOffline(file.id))) {
    if (hasAndroidBridge()) return getOfflineFilePath(file.id);
    const path = await target();
    await saveBinaryFile(path, await readOfflineCache(file.id));
    return path;
  }

  const path = await target();
  options.onProgress?.(0);
  await streamFileToLocalPath(file.channelId, file.messageId, path, options.onProgress, undefined, file.size, {
    segments: file.segments,
    enc: file.enc,
    plainSize: size,
  });
  return path;
}
