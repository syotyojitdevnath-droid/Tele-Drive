/**
 * Lists the files of a paired folder. On a computer it uses the walker for normal paths. On Android it
 * asks the native side, which can read exactly the folders the user picked and nothing else.
 * It only lists files; it never writes or deletes.
 */
import type { FolderListing } from "@/lib/native/androidBridge";
import type { FolderPair, ScanResult } from "@/lib/folderSync/types";
import type { LocalScanner } from "@/lib/folderSync/engine";

/** Files that browsers and Android are still writing, or that were moved to the bin. As in TreeRules.kt. */
export const TRANSIENT_EXCLUDES = [
  "**/.thumbnails", "**/.trash", "**/.Trash", "**/.trashed-*", "**/.pending-*",
  "**/*.part", "**/*.partial", "**/*.crdownload", "**/*.download", "**/*.opdownload",
];

export type SourceUnavailableReason = "missing" | "unreadable" | "permission" | "unsupported";

/** The phone folder cannot be read right now. The pair is kept; the user is asked to choose it again. */
export class SourceUnavailableError extends Error {
  constructor(public readonly reason: SourceUnavailableReason) {
    super(`Source folder unavailable: ${reason}`);
    this.name = "SourceUnavailableError";
  }
}

/** Some subfolders could not be read, so the listing is not trustworthy and the pass is retried later. */
export class ScanIncompleteError extends Error {
  constructor() {
    super("Scan incomplete: some folders could not be read");
    this.name = "ScanIncompleteError";
  }
}

export interface WalkedFileLike {
  absPath: string;
  relPath: string;
  size: number;
  mtimeMs: number;
}

export interface WalkRootLike {
  path: string;
  status: string;
}

export interface WalkResultLike {
  files: WalkedFileLike[];
  roots: WalkRootLike[];
  complete: boolean;
  cancelled: boolean;
}

export type WalkFn = (
  folders: { paths: string[]; excludes: string[] },
  opts?: { signal?: AbortSignal },
) => Promise<WalkResultLike>;

export function isFilesystemPath(uri: string): boolean {
  return uri.trim().length > 0 && !/^[a-z][a-z0-9+.-]*:\/\//i.test(uri);
}

/** A folder address from Android's folder picker. */
export function isAndroidFolder(uri: string): boolean {
  return /^content:\/\/[^/]+\/tree\/.+/.test(uri);
}

/**
 * Android reads only folders picked with its folder picker, computers only normal paths. A path typed
 * on Android would never be readable, so it is not accepted there.
 */
export function isSupportedSource(uri: string, isAndroid: boolean): boolean {
  return isAndroid ? isAndroidFolder(uri) : isFilesystemPath(uri);
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  return norm(a) === norm(b);
}

export function createLocalScanner(walk: WalkFn, excludes: string[]): LocalScanner {
  return {
    async scan(pair: FolderPair): Promise<ScanResult> {
      if (!isFilesystemPath(pair.sourceUri)) throw new SourceUnavailableError("unsupported");
      const result = await walk({ paths: [pair.sourceUri], excludes });
      const root = result.roots.find((r) => samePath(r.path, pair.sourceUri));
      const status = root?.status ?? "missing";
      if (status === "missing") throw new SourceUnavailableError("missing");
      if (status === "unreadable") throw new SourceUnavailableError("unreadable");
      if (!result.complete || result.cancelled) throw new ScanIncompleteError();
      // Telegram cannot store an empty file.
      const files = result.files.filter((f) => f.size > 0);
      return {
        entries: files.map((f) => ({
          relPath: f.relPath,
          size: f.size,
          mtimeMs: f.mtimeMs,
          absPath: f.absPath,
        })),
        skipped: result.files.length - files.length,
      };
    },
  };
}

/**
 * `list` returns the tree of one picked folder; `watch` also asks Android to report later changes.
 * Files that are never synced are already left out there (see TreeRules.kt).
 */
export function createAndroidScanner(
  list: (uri: string, watch: boolean) => Promise<FolderListing>,
): LocalScanner {
  return {
    async scan(pair: FolderPair): Promise<ScanResult> {
      if (!isAndroidFolder(pair.sourceUri)) throw new SourceUnavailableError("unsupported");
      const listing = await list(pair.sourceUri, true);
      if (listing.status !== "ok") throw new SourceUnavailableError(listing.status);
      if (!listing.complete) throw new ScanIncompleteError();
      return {
        entries: listing.files.map(([relPath, absPath, size, mtimeMs]) => ({ relPath, size, mtimeMs, absPath })),
        signature: listing.signature,
        skipped: listing.skipped,
      };
    },
  };
}
