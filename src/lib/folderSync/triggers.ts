/** Decides when Folder Sync runs, and keeps Android informed about the paired folders. */
import i18n from "@/i18n";
import { logger } from "@/lib/logger";
import { androidBridge, hasAndroidBridge, onNativeEvent, type NativeEvent } from "@/lib/native/androidBridge";
import { isAppVisible, onAppVisibilityChange } from "@/lib/native/appVisibility";
import { isAndroidFolder } from "@/lib/folderSync/localTree";
import type { SyncReason } from "@/lib/folderSync/runner";
import { useFolderSyncStore, type FolderSyncState } from "@/lib/folderSync/store";
import { cancelFollowUps, folderSyncRunner, nextFollowUpIn } from "@/lib/folderSync/wiring";

const PERIODIC_CHECK_MS = 5 * 60_000;
/** A background job waits this long for a file that is still being written. */
const FOLLOW_UP_PATIENCE_MS = 30_000;

const syncAll = (reason: SyncReason) => void folderSyncRunner.runAll(reason);

/** The paired folders Android should watch and check. Paused pairs are left out. */
export function foldersToCheck(state: Pick<FolderSyncState, "pairs" | "runtime">) {
  return state.pairs
    .filter((pair) => pair.enabled && isAndroidFolder(pair.sourceUri))
    .map((pair) => ({ id: pair.id, uri: pair.sourceUri, signature: state.runtime[pair.id]?.signature ?? "" }));
}

let publishedChecks = "";

function publishFolderChecks(): void {
  const folders = foldersToCheck(useFolderSyncStore.getState());
  const next = JSON.stringify(folders);
  if (next === publishedChecks) return;
  publishedChecks = next;
  void androidBridge.setFolderChecks(folders).catch((err) => {
    publishedChecks = "";
    logger.warn("[folderSync] could not update the background checks:", err);
  });
}

/** Asks Android to keep the app awake for new files, when the user wants that. */
async function applyWatching(): Promise<void> {
  const state = useFolderSyncStore.getState();
  const enabled = state.keepWatching && foldersToCheck(state).length > 0;
  try {
    const service = await androidBridge.setWatching(
      enabled
        ? {
            enabled,
            title: i18n.t("drive:transfers.native.watchingTitle"),
            text: i18n.t("drive:transfers.native.watchingText"),
          }
        : { enabled },
    );
    state.setWatchingAllowed(enabled ? service.running : null);
  } catch (err) {
    logger.warn("[folderSync] could not change background watching:", err);
  }
}

function handleNativeEvent(event: NativeEvent): void {
  const { pairs, patchRuntime, setWatchingAllowed } = useFolderSyncStore.getState();
  switch (event.type) {
    case "folder-changed": {
      const pair = pairs.find((p) => p.sourceUri === event.uri);
      if (pair) void folderSyncRunner.runPair(pair.id, "change");
      break;
    }
    case "folder-watch": {
      const pair = pairs.find((p) => p.sourceUri === event.uri);
      if (pair) patchRuntime(pair.id, { watch: event.complete ? "live" : "partial" });
      break;
    }
    case "network-available":
      syncAll("network");
      break;
    case "service-stopped":
      setWatchingAllowed(false);
      break;
  }
}

/** Android keeps the folder checks and the service in step with the pairs and the user's choice. */
function followOnAndroid(): () => void {
  let watched = "";
  const onChange = () => {
    publishFolderChecks();
    const state = useFolderSyncStore.getState();
    const next = `${state.keepWatching}:${foldersToCheck(state).length > 0}`;
    if (next === watched) return;
    watched = next;
    void applyWatching();
  };
  onChange();
  const unsubscribe = useFolderSyncStore.subscribe(onChange);

  let isStopped = false;
  let unlisten = () => {};
  void onNativeEvent(handleNativeEvent)
    .then((stop) => {
      if (isStopped) stop();
      else unlisten = stop;
    })
    .catch((err) => logger.warn("[folderSync] no native events:", err));
  return () => {
    isStopped = true;
    unsubscribe();
    unlisten();
  };
}

/**
 * Runs Folder Sync at start, regularly, when a network returns, when the user comes back to the app
 * and, on Android, as soon as a paired folder changes. Returns a function that stops all of it.
 */
export function startFolderSyncTriggers(): () => void {
  if (typeof window === "undefined") return () => {};
  const interval = window.setInterval(() => {
    if (isAppVisible() || useFolderSyncStore.getState().keepWatching) syncAll("periodic");
  }, PERIODIC_CHECK_MS);
  const onOnline = () => syncAll("network");
  window.addEventListener("online", onOnline);
  const stopVisibility = onAppVisibilityChange((visible) => {
    if (!visible) return;
    syncAll("resume");
    // Android may have ended the service in the meantime. It allows a new start now.
    if (hasAndroidBridge() && useFolderSyncStore.getState().keepWatching) void applyWatching();
  });
  const stopAndroid = hasAndroidBridge() ? followOnAndroid() : () => {};
  syncAll("start");
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("online", onOnline);
    stopVisibility();
    stopAndroid();
    cancelFollowUps();
  };
}

/** For a background job: syncs every folder and waits for files that were just written. */
export async function runFolderSyncUntilSettled(shouldStop: () => boolean): Promise<void> {
  await folderSyncRunner.runAll("change");
  for (let round = 0; round < 3 && !shouldStop(); round++) {
    const wait = nextFollowUpIn();
    if (wait === null || wait > FOLLOW_UP_PATIENCE_MS) return;
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (shouldStop()) return;
    await folderSyncRunner.runAll("change");
  }
}

/** Nothing may sync after logout. The pairs stay and continue when the same account signs in again. */
export async function stopFolderSyncForLogout(): Promise<void> {
  folderSyncRunner.stop();
  cancelFollowUps();
  if (!hasAndroidBridge()) return;
  publishedChecks = "";
  await androidBridge.setWatching({ enabled: false });
  await androidBridge.setFolderChecks([]);
}
