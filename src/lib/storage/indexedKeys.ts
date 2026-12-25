import type { TeleFile } from "../types";
import { fileSnapshotKey } from "./snapshotUnion";

const keysByChannel = new Map<string, Set<string>>();

/** Remember the file keys last written to, or read from, the Telegram index. */
export function rememberIndexedKeys(channelId: string, files: TeleFile[]): void {
  keysByChannel.set(channelId, new Set(files.map(fileSnapshotKey)));
}

export function readIndexedKeys(channelId: string): ReadonlySet<string> | null {
  return keysByChannel.get(channelId) ?? null;
}

export function resetIndexedKeysForTests(): void {
  keysByChannel.clear();
}
