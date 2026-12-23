import { fingerprintOf, type LocalEntry, type ManifestEntry } from "@/lib/folderSync/types";

export interface MovedEntry {
  from: string;
  to: string;
}

export interface TreeDiff {
  /** Files that have never been uploaded for this pair. */
  added: LocalEntry[];
  /** Files whose content changed since their last confirmed upload (a new version is needed). */
  changed: LocalEntry[];
  /** Renames or moves with identical size and mtime: only the mapping changes, no upload. */
  moved: MovedEntry[];
  /** Files whose version matches the manifest. */
  unchanged: LocalEntry[];
  /** Previously synced paths that no longer exist locally. Their remote copies are kept. */
  missingLocally: string[];
}

/**
 * Compares the current local tree with the manifest of confirmed uploads.
 * A path that disappeared and a new path with the same size and mtime are treated as one move, but
 * only when that match is unambiguous. Ambiguous matches are treated as new files (safe default).
 */
export function diffLocalTree(manifest: ManifestEntry[], current: LocalEntry[]): TreeDiff {
  const known = new Map(manifest.map((m) => [m.relPath, m]));
  const seen = new Set<string>();
  const result: TreeDiff = { added: [], changed: [], moved: [], unchanged: [], missingLocally: [] };
  const unmatched: LocalEntry[] = [];

  for (const entry of current) {
    seen.add(entry.relPath);
    const prev = known.get(entry.relPath);
    if (!prev) {
      unmatched.push(entry);
    } else if (prev.fingerprint === fingerprintOf(entry)) {
      result.unchanged.push(entry);
    } else {
      result.changed.push(entry);
    }
  }

  // Grouped by version first, so that a folder with many thousands of files stays fast.
  const missing = manifest.filter((m) => !seen.has(m.relPath));
  const goneByVersion = new Map<string, ManifestEntry[]>();
  for (const m of missing) goneByVersion.set(m.fingerprint, [...(goneByVersion.get(m.fingerprint) ?? []), m]);
  const newPerVersion = new Map<string, number>();
  for (const entry of unmatched) {
    const version = fingerprintOf(entry);
    newPerVersion.set(version, (newPerVersion.get(version) ?? 0) + 1);
  }

  const usedMissing = new Set<string>();
  for (const entry of unmatched) {
    const version = fingerprintOf(entry);
    const gone = goneByVersion.get(version) ?? [];
    if (gone.length === 1 && newPerVersion.get(version) === 1) {
      usedMissing.add(gone[0].relPath);
      result.moved.push({ from: gone[0].relPath, to: entry.relPath });
    } else {
      result.added.push(entry);
    }
  }
  for (const m of missing) {
    if (!usedMissing.has(m.relPath)) result.missingLocally.push(m.relPath);
  }
  return result;
}
