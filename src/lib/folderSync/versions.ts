import { findBackupVersions, type ManifestVersion } from "@/lib/backup/manifest";
import { useFolderSyncStore } from "@/lib/folderSync/store";
import { manifestKeyFor } from "@/lib/folderSync/telegramAdapter";
import { getDeletedMessageIds } from "@/lib/storage/tombstones";

/** Earlier versions that Folder Sync kept for the file whose current upload is `messageId`. */
export async function findSyncedVersions(channelId: string, messageId: number): Promise<ManifestVersion[]> {
  const deleted = getDeletedMessageIds(channelId);
  for (const pair of useFolderSyncStore.getState().pairs) {
    if (pair.targetChannelId !== channelId) continue;
    const versions = await findBackupVersions(manifestKeyFor(pair.id), messageId);
    if (versions.length > 0) return versions.filter((version) => !deleted.has(version.messageId));
  }
  return [];
}
