/**
 * Connects uploads and Folder Sync to Android: the notification, the service that keeps the app awake,
 * the events Android sends back and the work it asks for in the background.
 */
import i18n from "@/i18n";
import { logger } from "@/lib/logger";
import { isFolderSyncSending, onFolderSyncActivity } from "@/lib/folderSync/activity";
import { pauseAllPairs } from "@/lib/folderSync/pairActions";
import { useFolderSyncStore } from "@/lib/folderSync/store";
import { runFolderSyncUntilSettled, stopFolderSyncForLogout } from "@/lib/folderSync/triggers";
import { folderSyncRunner } from "@/lib/folderSync/wiring";
import {
  androidBridge,
  hasAndroidBridge,
  onNativeEvent,
  type BackgroundWork,
  type NativeEvent,
  type TransferRoute,
} from "@/lib/native/androidBridge";
import { onAppVisibilityChange, setNativeForeground } from "@/lib/native/appVisibility";
import { summarizeTransfers, type SyncActivity } from "@/lib/transfers/summary";
import { sessionTexts } from "@/lib/transfers/texts";
import { TransferSession } from "@/lib/transfers/transferSession";
import { clearDurableQueue } from "@/lib/upload/durableQueue";
import {
  cancelAllUploads,
  pauseUploads,
  resumeAfterNetworkReturns,
  resumeUploads,
  uploadsPausedBy,
} from "@/lib/upload/uploadManager";
import { useFileStore } from "@/stores/fileStore";

function syncActivity(): SyncActivity {
  const { runtime } = useFolderSyncStore.getState();
  const uploading = Object.values(runtime).filter((r) => r.status === "uploading");
  const current = uploading.find((r) => r.current)?.current ?? null;
  return {
    active: isFolderSyncSending(),
    left: uploading.reduce((sum, r) => sum + r.counts.pending, 0),
    current: current && { sent: current.sent, total: current.total },
  };
}

/** Uploads that have to be finished later if the app stops now. A pause by the user is not one. */
function pendingUploads(): number {
  const waiting = useFileStore
    .getState()
    .uploadQueue.filter((item) => item.status === "pending" || item.status === "uploading").length;
  const sync = syncActivity();
  return (uploadsPausedBy() === "user" ? 0 : waiting) + (sync.active ? sync.left : 0);
}

const session = new TransferSession({
  report: (report) => androidBridge.reportUploads(report),
  finish: (end) => androidBridge.finishUploads(end),
  texts: sessionTexts((key, options = {}) => i18n.t(`drive:${key}`, options)),
  pendingUploads,
  now: () => Date.now(),
  setTimer: (run, delayMs) => setTimeout(run, delayMs),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  onRefused: (reason) => logger.warn(`[transfers] Android does not keep the app awake: ${reason}`),
  log: (message, err) => logger.warn(`[transfers] ${message}:`, err),
});

const report = () => session.update(summarizeTransfers(useFileStore.getState().uploadQueue, syncActivity()));

/** Something that would be sent now if it could. Waiting for a retry or a network does not count. */
function hasRunningUploads(): boolean {
  return useFileStore
    .getState()
    .uploadQueue.some((item) => item.status === "uploading" || (item.status === "pending" && !item.waitReason));
}

function uploadsSettled(shouldStop: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (hasRunningUploads() && !shouldStop()) return;
      clearInterval(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = useFileStore.subscribe(check);
    const timer = setInterval(check, 1_000);
    check();
  });
}

/** The background job Android waits for, if any. */
let currentJob = 0;

async function runBackgroundWork(id: number, kind: BackgroundWork): Promise<void> {
  currentJob = id;
  const isOver = () => currentJob !== id;
  try {
    if (kind === "resume-uploads") {
      if (uploadsPausedBy() !== "user") resumeUploads();
      await uploadsSettled(isOver);
    } else {
      await runFolderSyncUntilSettled(isOver);
    }
  } catch (err) {
    logger.warn("[transfers] background work failed:", err);
  }
  if (isOver()) return;
  currentJob = 0;
  await androidBridge.backgroundWorkDone(id, kind === "resume-uploads" && pendingUploads() > 0);
}

/** Android takes the time back. What Telegram has confirmed is kept and not sent again. */
function stopForAndroid(): void {
  pauseUploads("system");
  folderSyncRunner.stop();
}

function handleNativeEvent(event: NativeEvent, openRoute: (route: TransferRoute) => void): void {
  switch (event.type) {
    case "app-state":
      setNativeForeground(event.foreground);
      break;
    case "open-route":
      openRoute(event.route);
      break;
    case "pause-requested":
      pauseUploads("user");
      if (isFolderSyncSending()) pauseAllPairs();
      break;
    case "network-available":
      resumeAfterNetworkReturns();
      break;
    case "service-stopped":
      stopForAndroid();
      break;
    case "background-work":
      void runBackgroundWork(event.id, event.kind).catch((err) =>
        logger.warn("[transfers] could not answer a background job:", err),
      );
      break;
    case "background-work-ending":
      if (event.id !== currentJob) break;
      currentJob = 0;
      // An upload session has its own service and may go on without the job.
      if (!session.isOpen || session.isRefused) stopForAndroid();
      void androidBridge.backgroundWorkDone(event.id, pendingUploads() > 0).catch(() => {});
      break;
  }
}

/**
 * Starts reporting to Android and listening to it. `openRoute` shows the screen a notification stands
 * for. On other platforms only the network handling applies. Returns a function that stops everything.
 */
export function startTransferServices(openRoute: (route: TransferRoute) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const stops: Array<() => void> = [];
  window.addEventListener("online", resumeAfterNetworkReturns);
  stops.push(() => window.removeEventListener("online", resumeAfterNetworkReturns));

  if (hasAndroidBridge()) {
    let isStopped = false;
    stops.push(() => {
      isStopped = true;
      session.stop();
    });
    stops.push(
      useFileStore.subscribe((state, before) => {
        if (state.uploadQueue !== before.uploadQueue) report();
      }),
      useFolderSyncStore.subscribe((state, before) => {
        if (state.runtime !== before.runtime) report();
      }),
      onFolderSyncActivity(report),
      onAppVisibilityChange((visible) => {
        if (!visible) return;
        session.appBecameVisible();
        if (uploadsPausedBy() === "system") resumeUploads();
      }),
    );
    void onNativeEvent((event) => handleNativeEvent(event, openRoute))
      .then(async (unlisten) => {
        if (isStopped) return unlisten();
        stops.push(unlisten);
        // Asked after listening has started, so that no change is missed in between.
        const state = await androidBridge.appState();
        setNativeForeground(state.foreground);
        if (state.route) openRoute(state.route);
      })
      .catch((err) => logger.warn("[transfers] no connection to Android:", err));
    report();
  }
  return () => stops.forEach((stop) => stop());
}

/** Ends everything that sends data or runs in the background. Nothing in Telegram is deleted. */
export async function stopTransfersForLogout(): Promise<void> {
  cancelAllUploads();
  if (hasAndroidBridge()) session.stop();
  await Promise.all([clearDurableQueue(), stopFolderSyncForLogout()]).catch((err) =>
    logger.warn("[transfers] could not stop everything for the logout:", err),
  );
}
