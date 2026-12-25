import type { TeleFile } from "../types";

/** Stable identity: a confirmed Telegram message, otherwise the local id. */
export function fileSnapshotKey(file: TeleFile): string {
  const messageId = Number(file.messageId);
  if (Number.isFinite(messageId) && messageId > 0) return `m:${messageId}`;
  return `i:${file.id}`;
}

/**
 * Combine a caller snapshot with the live store.
 *
 * The live store is the deletion authority. A shorter `incoming` list cannot
 * drop confirmed files that are still in memory, and a longer stale
 * `incoming` list cannot put back a file the store has already removed.
 * `previousPending` is only a tie-break for files the store still has.
 */
export function mergeIndexSnapshots(
  incoming: TeleFile[],
  live: TeleFile[],
  previousPending: TeleFile[] | null = null,
): TeleFile[] {
  const out: TeleFile[] = [];
  const seen = new Set<string>();
  const liveKeys = new Set(live.map(fileSnapshotKey));

  const push = (file: TeleFile) => {
    const key = fileSnapshotKey(file);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(file);
  };

  for (const file of live) push(file);
  // No live catalog yet: the incoming list is the only copy.
  if (live.length === 0) {
    for (const file of incoming) push(file);
  }
  if (previousPending) {
    for (const file of previousPending) {
      if (!liveKeys.has(fileSnapshotKey(file))) continue;
      push(file);
    }
  }
  return out;
}

/** Keep `base` and append rows from `extra` that it does not already contain. */
export function appendMissing(base: TeleFile[], extra: TeleFile[]): TeleFile[] {
  const out = base.slice();
  const seen = new Set(base.map(fileSnapshotKey));
  for (const file of extra) {
    const key = fileSnapshotKey(file);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(file);
  }
  return out;
}

/**
 * Apply a remote index without dropping uploads the index has not seen yet.
 * A file already observed in an earlier index, including the newest one, is
 * not put back when this snapshot omits it.
 */
export function mergeRemotePreservingUnindexedTail(
  remote: TeleFile[],
  local: TeleFile[],
  options: {
    /** Keys seen in an earlier index snapshot during this session. */
    previouslyIndexedKeys?: ReadonlySet<string> | null;
  } = {},
): TeleFile[] {
  let remoteMax = 0;
  for (const file of remote) {
    const id = Number(file.messageId);
    if (Number.isFinite(id) && id > remoteMax) remoteMax = id;
  }
  const out = remote.slice();
  const seen = new Set(remote.map(fileSnapshotKey));
  const prior = options.previouslyIndexedKeys ?? null;
  for (const file of local) {
    const key = fileSnapshotKey(file);
    if (seen.has(key)) continue;
    if (prior?.has(key)) continue;
    const id = Number(file.messageId);
    if (!Number.isFinite(id) || id <= remoteMax) continue;
    seen.add(key);
    out.push(file);
  }
  return out;
}

/** Drop rows another device already removed from a snapshot that is not on Telegram yet. */
export function withoutOmittedFiles(state: TeleFile[], keys: ReadonlySet<string>): TeleFile[] {
  if (keys.size === 0) return state;
  return state.filter((file) => !keys.has(fileSnapshotKey(file)));
}

