import type { TeleFile } from "@/lib/types";
import { isUnderBackupRoot } from "@/lib/backup/visibility";
import { normalizeFolderPath } from "@/lib/utils";

export interface DestinationFolder {
  name: string;
  path: string;
}

function isFolder(file: TeleFile): boolean {
  return file.mime === "inode/directory" || file.mime === "application/x-directory";
}

/** Joins a TeleDrive folder and a name. */
export function childPath(parent: string, name: string): string {
  return parent === "/" ? `/${name}` : `${parent}/${name}`;
}

/** The TeleDrive folders directly inside `parent` that can receive files. Old device backups are left out. */
export function listDestinationFolders(files: TeleFile[], parent: string): DestinationFolder[] {
  const paths = new Map<string, DestinationFolder>();
  for (const file of files) {
    if (!isFolder(file) || file.trashed || file.archived) continue;
    if (normalizeFolderPath(file.folderPath) !== parent) continue;
    const path = childPath(parent, file.name);
    if (!isUnderBackupRoot(path)) paths.set(path, { name: file.name, path });
  }
  return [...paths.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
