/** Follows a rename or move in the phone folder with the matching TeleDrive entry. Nothing is deleted. */
import type { TeleFile } from "@/lib/types";
import { normalizeFolderPath } from "@/lib/utils";

export interface CatalogMove {
  messageId: number;
  /** Where Folder Sync may have put the file: the folder at upload time and the pair's current one. */
  from: { folderPaths: string[]; name: string };
  to: { folderPath: string; name: string };
}

/**
 * Moves entries that are still where Folder Sync put them. When the user has renamed or moved the file
 * inside TeleDrive, their choice stays. Returns the same array when nothing changes.
 */
export function moveInCatalog(files: TeleFile[], channelId: string, moves: CatalogMove[]): TeleFile[] {
  const byMessage = new Map(moves.map((move) => [move.messageId, move]));
  let changed = false;
  const next = files.map((file) => {
    const move = file.channelId === channelId ? byMessage.get(Number(file.messageId)) : undefined;
    if (!move) return file;
    const folder = normalizeFolderPath(file.folderPath);
    const isWhereSyncPutIt =
      file.name === move.from.name && move.from.folderPaths.some((path) => normalizeFolderPath(path) === folder);
    if (!isWhereSyncPutIt) return file;
    changed = true;
    return { ...file, name: move.to.name, folderPath: normalizeFolderPath(move.to.folderPath) };
  });
  return changed ? next : files;
}
