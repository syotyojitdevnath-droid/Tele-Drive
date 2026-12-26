/** What the user can do with a folder pair. None of these actions deletes a file, here or in Telegram. */
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { currentChannelId } from "@/lib/telegram/currentChannel";
import { isIndexReady } from "@/lib/telegram/indexReadiness";
import { ensureDroppedEmptyFolders } from "@/lib/upload/uploadManager";
import { isAndroidFolder } from "@/lib/folderSync/localTree";
import { updatePair, type AddPairResult } from "@/lib/folderSync/pairs";
import { folderName } from "@/lib/folderSync/presentation";
import { useFolderSyncStore } from "@/lib/folderSync/store";
import type { FolderPair } from "@/lib/folderSync/types";
import { folderSyncAdapter, folderSyncRunner } from "@/lib/folderSync/wiring";

export interface PickedSource {
  uri: string;
  /** Path as Android or the computer shows it, for example "DCIM/Camera". */
  label: string;
}

const store = () => useFolderSyncStore.getState();

/** Opens the system's folder picker. Resolves with null when the user does not choose a folder. */
export async function pickSourceFolder(previous = ""): Promise<PickedSource | null> {
  if (hasAndroidBridge()) {
    const picked = await androidBridge.pickFolder(isAndroidFolder(previous) ? previous : "");
    return picked && { uri: picked.uri, label: picked.name };
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ directory: true, multiple: false, ...(previous ? { defaultPath: previous } : {}) });
  return typeof picked === "string" ? { uri: picked, label: folderName(picked) || picked } : null;
}

/** Gives up Android's read permission for a folder that no pair uses. */
export async function releaseSourceFolder(uri: string): Promise<void> {
  if (!hasAndroidBridge() || !isAndroidFolder(uri)) return;
  if (store().pairs.some((pair) => pair.sourceUri === uri)) return;
  await androidBridge.releaseUri(uri);
}

export type CreatePairResult = AddPairResult | { ok: false; reason: "not-ready" };

function newPairId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `pair-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function createPair(source: PickedSource, targetFolderPath: string): Promise<CreatePairResult> {
  const channelId = await currentChannelId();
  if (!channelId) return { ok: false, reason: "not-ready" };
  const result = store().addPair(
    { sourceLabel: source.label, sourceUri: source.uri, targetChannelId: channelId, targetFolderPath },
    newPairId(),
    Date.now(),
  );
  if (result.ok) {
    // The folder shows up in TeleDrive right away, also when there is nothing to upload yet.
    if (isIndexReady()) await ensureDroppedEmptyFolders([result.pair.targetFolderPath], "/");
    void folderSyncRunner.runPair(result.pair.id, "start");
  }
  return result;
}

export function pausePair(id: string): void {
  store().setEnabled(id, false);
  store().patchRuntime(id, { status: "paused", current: null });
  folderSyncRunner.interrupt(id);
}

export function resumePair(id: string): void {
  store().setEnabled(id, true);
  store().patchRuntime(id, { status: "scanning", current: null });
  void folderSyncRunner.runPair(id, "resume");
}

/** The pause button of the notification pauses everything that would send data. */
export function pauseAllPairs(): void {
  for (const pair of store().pairs) if (pair.enabled) pausePair(pair.id);
}

export async function removePair(pair: FolderPair): Promise<void> {
  folderSyncRunner.interrupt(pair.id);
  store().removePair(pair.id);
  await releaseSourceFolder(pair.sourceUri);
}

/**
 * Lets the user choose the phone folder again, after its permission was withdrawn or it was moved.
 * Files that are already in TeleDrive stay known, so they are not uploaded again.
 */
export async function reconnectSource(pair: FolderPair): Promise<AddPairResult | null> {
  const picked = await pickSourceFolder(pair.sourceUri);
  if (!picked) return null;
  const change = { sourceUri: picked.uri, sourceLabel: picked.label };
  const result = await folderSyncRunner.exclusive(async () => {
    const allowed = updatePair(store().pairs, pair.id, change);
    if (!allowed.ok || picked.uri === pair.sourceUri) return allowed;
    await folderSyncAdapter.relink(pair, picked.uri);
    return store().changePair(pair.id, change);
  });
  if (!result.ok) {
    await releaseSourceFolder(picked.uri);
    return result;
  }
  await releaseSourceFolder(pair.sourceUri);
  void folderSyncRunner.runPair(pair.id, "manual");
  return result;
}

/** Sends new and changed files to another TeleDrive folder. Files already uploaded stay where they are. */
export function changeDestination(pair: FolderPair, targetFolderPath: string): AddPairResult {
  const result = store().changePair(pair.id, { targetFolderPath });
  if (result.ok) void folderSyncRunner.runPair(pair.id, "manual");
  return result;
}

/** Creates the pair's TeleDrive folder again after it was deleted or renamed. */
export async function recreateDestination(pair: FolderPair): Promise<void> {
  await ensureDroppedEmptyFolders([pair.targetFolderPath], "/");
  await folderSyncRunner.runPair(pair.id, "manual");
}
