/**
 * Folder Sync data model. Sync is strictly one-way: phone folder → TeleDrive folder.
 * Local deletions never delete remote data, and remote changes never touch local files.
 */

export interface FolderPair {
  id: string;
  /** Human-readable name of the phone folder (for display only). */
  sourceLabel: string;
  /** Stable identity of the folder: a path on a computer, or the address from Android's folder picker. */
  sourceUri: string;
  /** Telegram channel that backs the TeleDrive destination. */
  targetChannelId: string;
  /** Destination folder path inside TeleDrive, for example "/Phone/Camera". */
  targetFolderPath: string;
  enabled: boolean;
  createdAt: number;
}

/** A file as seen by the local scanner. `relPath` uses "/" separators and never starts with "/". */
export interface LocalEntry {
  relPath: string;
  size: number;
  mtimeMs: number;
  /** Path or Android document address of the file, used only to read its bytes for upload. */
  absPath?: string;
}

export interface ScanResult {
  entries: LocalEntry[];
  /** Fingerprint of the whole folder. A background check compares it without the app's help. */
  signature?: string;
  /** Files that cannot be uploaded: empty files and online-only documents. */
  skipped?: number;
}

/** The last known state of a local file that was confirmed uploaded. */
export interface ManifestEntry {
  relPath: string;
  size: number;
  mtimeMs: number;
  /** Fingerprint of the content version that was uploaded. */
  fingerprint: string;
  /** Platform path of the local file at its last confirmed state (used to re-key moves). */
  absPath?: string;
}

export type JobStatus = "pending" | "uploading" | "uploaded" | "failed";

export interface SyncJob {
  /** Idempotency key: pair + path + content version. Re-scanning never creates a second job. */
  key: string;
  pairId: string;
  relPath: string;
  size: number;
  mtimeMs: number;
  fingerprint: string;
  /** Platform path captured at enqueue time, used to read the bytes for upload. */
  absPath?: string;
  status: JobStatus;
  attempts: number;
  /** Earliest time (ms) the job may run again, used for FloodWait and retry backoff. */
  retryAt: number;
  lastError?: string;
}

export function fingerprintOf(entry: Pick<LocalEntry, "size" | "mtimeMs">): string {
  return `${entry.size}:${Math.floor(entry.mtimeMs)}`;
}

export function jobKeyOf(pairId: string, relPath: string, fingerprint: string): string {
  return `${pairId}\u0000${relPath}\u0000${fingerprint}`;
}
