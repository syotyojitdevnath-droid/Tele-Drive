import { isBrowserImage } from "@/lib/preview/imageCache";
import { getFileExtension, VIDEO_EXTS } from "@/lib/files/fileUtils";

interface TapFile {
  name: string;
  mime?: string | null;
}

/** True for video files by MIME type or by a known video extension. */
export function isVideoFile(file: TapFile): boolean {
  const mime = (file.mime || "").toLowerCase();
  return mime.startsWith("video/") || VIDEO_EXTS.has(getFileExtension(file.name).toLowerCase());
}

/**
 * Files that open on a single tap (no selection, no modifier key): browser-renderable images
 * and videos. Everything else keeps the existing select-on-tap / open-on-double-tap behaviour.
 */
export function isSingleTapPreviewable(file: TapFile): boolean {
  return isBrowserImage(file as { name: string; mime: string }) || isVideoFile(file);
}

/**
 * Prevents one physical tap or double-click from opening the same preview twice. A browser fires
 * `click` before `dblclick`, and a double-click also produces two clicks, so the first open is
 * recorded and repeat opens of the same file within `windowMs` are ignored.
 */
export function createOpenGate(windowMs = 700, now: () => number = () => Date.now()) {
  let last: { id: string; at: number } | null = null;
  return {
    /** Returns true when the file should open now, false when this gesture already opened it. */
    tryOpen(id: string): boolean {
      const t = now();
      if (last && last.id === id && t - last.at < windowMs) return false;
      last = { id, at: t };
      return true;
    },
  };
}
