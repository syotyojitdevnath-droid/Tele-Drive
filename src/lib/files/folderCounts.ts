import type { TeleFile } from "../types";
import { isBrowserImage } from "../preview/imageCache";

export type FileSortKey =
  | "name_asc"
  | "name_desc"
  | "date_asc"
  | "date_desc"
  | "size_asc"
  | "size_desc";

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function isDirectoryFile(file: { mime?: string }): boolean {
  return file.mime === "inode/directory" || file.mime === "application/x-directory";
}

function stamp(file: TeleFile): number {
  return file.lastOpenedAt || file.uploadedAt || 0;
}

/** Same ordering the folder grid uses, so the viewer index matches the grid. */
export function compareFolderFiles(a: TeleFile, b: TeleFile, sortBy: string): number {
  const aDir = isDirectoryFile(a);
  const bDir = isDirectoryFile(b);
  if (aDir && !bDir) return -1;
  if (!aDir && bDir) return 1;
  switch (sortBy) {
    case "name_desc":
      return nameCollator.compare(b.name, a.name);
    case "date_asc":
      return stamp(a) - stamp(b);
    case "date_desc":
      return stamp(b) - stamp(a);
    case "size_asc":
      return a.size - b.size;
    case "size_desc":
      return b.size - a.size;
    default:
      return nameCollator.compare(a.name, b.name);
  }
}

export interface FolderCount {
  /** Every non-folder file in the folder. */
  allFiles: number;
  /** Files the image viewer can open (`isBrowserImage`). */
  images: number;
  /** Documents, video, audio, HEIC, and anything else that is not a browser image. */
  nonImages: number;
}

/**
 * Authoritative counts for one folder. The grid "all files" total and the
 * image-viewer total are different sets on purpose.
 */
export function countFolderFiles(
  files: TeleFile[],
  folderPath: string,
  flags: { trashed?: boolean; archived?: boolean } = {},
): FolderCount {
  const trashed = !!flags.trashed;
  const archived = !!flags.archived;
  let allFiles = 0;
  let images = 0;
  for (const file of files) {
    if (file.folderPath !== folderPath) continue;
    if (!!file.trashed !== trashed) continue;
    if (!!file.archived !== archived) continue;
    if (isDirectoryFile(file)) continue;
    allFiles++;
    if (isBrowserImage(file)) images++;
  }
  return { allFiles, images, nonImages: allFiles - images };
}

/**
 * Counts for a list the UI is already showing (one folder, search, recent).
 * Directories are ignored. Images use the same predicate as the viewer.
 */
export function summarizeFileList(files: TeleFile[]): FolderCount {
  let allFiles = 0;
  let images = 0;
  for (const file of files) {
    if (isDirectoryFile(file)) continue;
    allFiles++;
    if (isBrowserImage(file)) images++;
  }
  return { allFiles, images, nonImages: allFiles - images };
}

/** Full image sequence for the viewer. Never a single rendered page. */
export function imageSequence(
  files: TeleFile[],
  folderPath: string,
  flags: { trashed?: boolean; archived?: boolean },
  sortBy: string,
): TeleFile[] {
  const trashed = !!flags.trashed;
  const archived = !!flags.archived;
  const images = files.filter(
    (file) =>
      file.folderPath === folderPath &&
      !!file.trashed === trashed &&
      !!file.archived === archived &&
      isBrowserImage(file),
  );
  images.sort((a, b) => compareFolderFiles(a, b, sortBy));
  return images;
}
