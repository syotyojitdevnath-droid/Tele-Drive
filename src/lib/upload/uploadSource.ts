/**
 * The bytes of an upload: a browser `File`, a path on disk, or the address of a file that the user
 * picked with Android's file picker. Only the last kind can still be read after the app was restarted.
 */
import { invoke } from "@tauri-apps/api/core";
import { logger } from "@/lib/logger";
import { androidBridge, hasAndroidBridge, isContentUri } from "@/lib/native/androidBridge";
import type { UploadItem } from "../types";

/** The path or picked address of an upload, or null for a browser `File`. */
export function sourcePathOf(item: Pick<UploadItem, "file">): string | null {
  const file = item.file;
  if (!file || typeof file !== "object" || !("path" in file)) return null;
  return typeof file.path === "string" && file.path ? file.path : null;
}

/** Identifies the source, so that the same file is not queued twice for the same folder. */
export function sourceKeyOf(item: Pick<UploadItem, "file">): string {
  const path = sourcePathOf(item);
  if (path) return path;
  return item.file instanceof File ? String(item.file.lastModified) : "";
}

/** Makes a picked Android file readable and returns its real size. Throws when it is gone. */
export async function prepareSource(path: string): Promise<number> {
  return invoke<number>("prepare_upload_source", { path });
}

/** Closes a source. `forget` also gives up the stored permission once the file is not needed any more. */
export async function closeSource(path: string | null, forget: boolean): Promise<void> {
  if (!path || !isContentUri(path)) return;
  try {
    await invoke("release_upload_source", { path });
    if (forget && hasAndroidBridge()) await androidBridge.releaseUri(path);
  } catch (err) {
    logger.debug("[uploadSource] could not close a source:", err);
  }
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Preview picture for a picked Android photo or video, made by Android itself. Returns null when the
 * file has none; the upload does not depend on it.
 */
export async function nativeThumbnail(path: string, mime: string): Promise<Uint8Array | null> {
  if (!isContentUri(path) || !hasAndroidBridge()) return null;
  if (!mime.startsWith("image/") && !mime.startsWith("video/")) return null;
  try {
    const jpeg = await androidBridge.thumbnail(path, mime);
    return jpeg ? base64ToBytes(jpeg) : null;
  } catch (err) {
    logger.debug("[uploadSource] no native thumbnail:", err);
    return null;
  }
}
