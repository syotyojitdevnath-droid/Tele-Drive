import { logger } from "@/lib/logger";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { closeSource, prepareSource } from "./uploadSource";
import { addFilesToUploadQueue } from "./uploadManager";

/**
 * Android's own file picker. Files chosen there can be read again after a restart, so their uploads
 * survive one. A file from the page's picker cannot.
 */
async function pickAndroidFiles(): Promise<void> {
  const picked = await androidBridge.pickFiles();
  const files = await Promise.all(
    picked.map(async ({ uri, name, size, mime }) => ({
      name,
      path: uri,
      type: mime,
      // Some providers do not state a size, so the file itself is asked. An unreadable one stays 0.
      size: size > 0 ? size : await prepareSource(uri).catch(() => 0),
    })),
  );
  for (const file of files) if (file.size === 0) void closeSource(file.path, true);
  addFilesToUploadQueue(files);
}

export async function triggerFilePicker(): Promise<void> {
  if (hasAndroidBridge()) {
    try {
      await pickAndroidFiles();
      return;
    } catch (err) {
      logger.warn("[fileSelector] Android's file picker is not available:", err);
    }
  }
  await pickWithHtmlInput();
}

/**
 * Triggers the standard HTML browser file picker and enqueues selected files for upload.
 * Appends the hidden input to document.body so WebKit/WKWebView and Chromium browsers
 * treat it as a trusted, connected DOM element without dismissing it prematurely.
 */
async function pickWithHtmlInput(): Promise<void> {
  return new Promise<void>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.style.position = "fixed";
    input.style.top = "-9999px";
    input.style.left = "-9999px";
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    document.body.appendChild(input);

    let resolved = false;
    const cleanup = () => {
      if (!resolved) {
        resolved = true;
        if (input.parentNode) {
          input.parentNode.removeChild(input);
        }
        resolve();
      }
    };

    input.onchange = (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files && files.length > 0) {
        addFilesToUploadQueue(Array.from(files));
      }
      cleanup();
    };

    input.oncancel = () => {
      cleanup();
    };

    input.click();
  });
}

/**
 * Triggers the standard HTML browser directory picker and enqueues selected files for upload.
 * Recursively selects all files inside chosen folders.
 */
export async function triggerFolderPicker(): Promise<void> {
  return new Promise<void>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;

    // Set folder select attributes for WebKit/Blink browsers
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.style.position = "fixed";
    input.style.top = "-9999px";
    input.style.left = "-9999px";
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    document.body.appendChild(input);

    let resolved = false;
    const cleanup = () => {
      if (!resolved) {
        resolved = true;
        if (input.parentNode) {
          input.parentNode.removeChild(input);
        }
        resolve();
      }
    };

    input.onchange = (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files && files.length > 0) {
        addFilesToUploadQueue(Array.from(files));
      }
      cleanup();
    };

    input.oncancel = () => {
      cleanup();
    };

    input.click();
  });
}
