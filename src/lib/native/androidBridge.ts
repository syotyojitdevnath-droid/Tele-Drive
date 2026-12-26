/**
 * Typed access to the Android parts of the app. The native side is `NativeBridgePlugin.kt`; the
 * method names are allow-listed in `src-tauri/src/native_bridge.rs`.
 *
 * Every call needs `hasAndroidBridge()` to be true. Other platforms keep their own behaviour.
 */
import { invoke } from "@tauri-apps/api/core";
import { getPlatform } from "@/lib/platform";
import { isTauriRuntime } from "@/lib/runtime/bridge";

export function hasAndroidBridge(): boolean {
  return isTauriRuntime() && getPlatform() === "android";
}

/** Address of a file or folder that the user picked with an Android picker. */
export function isContentUri(path: string): boolean {
  return path.startsWith("content://");
}

export type TransferRoute = "transfers" | "folder-sync";

export interface UploadReport {
  title: string;
  text: string;
  /** 0–100, or null while the total is unknown. */
  percent: number | null;
  /** True while nothing can be sent, for example without a network. */
  waiting: boolean;
  /** Uploads that would have to be finished later if the app stopped now. */
  pending: number;
  route: TransferRoute;
}

export interface ServiceState {
  running: boolean;
  /** Why Android refused to keep the app awake, when `running` is false. */
  reason?: string;
}

export interface NotificationState {
  allowed: boolean;
  /** False when Android no longer shows the question and only its settings page helps. */
  canAsk: boolean;
}

export interface PickedFile {
  uri: string;
  name: string;
  size: number;
  modified: number;
  mime: string;
  /** False when Android gave access only until the app closes. */
  persisted: boolean;
}

export interface PickedFolder {
  uri: string;
  name: string;
}

export type FolderListing =
  | { status: "permission" | "missing" }
  | {
      status: "ok";
      /** False when a subfolder could not be read. */
      complete: boolean;
      /** Empty files and online-only documents. */
      skipped: number;
      signature: string;
      files: Array<[path: string, uri: string, size: number, modified: number]>;
    };

export type StopReason = "APP_CLOSED" | "TIME_LIMIT" | "NOT_RESPONDING";
export type BackgroundWork = "resume-uploads" | "folder-check";

export type NativeEvent =
  | { type: "app-state"; foreground: boolean }
  | { type: "open-route"; route: TransferRoute }
  | { type: "pause-requested" }
  | { type: "network-available" }
  | { type: "service-stopped"; reason: StopReason }
  | { type: "background-work"; id: number; kind: BackgroundWork }
  | { type: "background-work-ending"; id: number }
  | { type: "folder-changed"; uri: string }
  | { type: "folder-watch"; uri: string; complete: boolean };

function call<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  return invoke<T>("native_bridge", { method, args });
}

export const androidBridge = {
  appState: () => call<{ foreground: boolean; route?: TransferRoute; sdk: number }>("appState"),
  configure: (language: string) => call<void>("configure", { language }),

  reportUploads: (report: UploadReport) => call<ServiceState>("reportUploads", { ...report }),
  finishUploads: (end: { pending: number; title?: string; text?: string; route?: TransferRoute }) =>
    call<void>("finishUploads", { ...end }),
  setWatching: (watching: { enabled: boolean; title?: string; text?: string }) =>
    call<ServiceState>("setWatching", { ...watching }),
  backgroundWorkDone: (id: number, reschedule: boolean) => call<void>("backgroundWorkDone", { id, reschedule }),

  notificationStatus: () => call<NotificationState>("notificationStatus"),
  requestNotifications: () => call<NotificationState>("requestNotifications"),
  openAppSettings: () => call<void>("openAppSettings"),
  /** Shows a file from the preview cache or the offline folder in another app. */
  openFile: (path: string, mime: string) => call<void>("openFile", { path, mime }),

  pickFiles: async () => (await call<{ files: PickedFile[] }>("pickFiles")).files,
  /** Opens Android's folder picker. Resolves with null when the user goes back without choosing. */
  pickFolder: async (previousUri = ""): Promise<PickedFolder | null> => {
    const picked = await call<{ uri?: string; name?: string }>("pickFolder", { uri: previousUri });
    return picked.uri ? { uri: picked.uri, name: picked.name ?? "" } : null;
  },
  /**
   * Creates a new file under a persisted folder. The native side picks a free name
   * ("photo (2).jpg") when that name already exists.
   */
  createMappedDownload: async (tree: string, name: string, mime: string) =>
    (await call<{ uri: string }>("createMappedDownload", { tree, name, mime })).uri,
  /** Remembers whether the recents screen should hide the app. Does not pause transfers. */
  setBackgroundLock: (enabled: boolean) => call<void>("setBackgroundLock", { enabled }),
  releaseUri: (uri: string) => call<void>("releaseUri", { uri }),

  listFolder: (uri: string, watch: boolean) => call<FolderListing>("listFolder", { uri, watch }),
  setFolderChecks: (folders: Array<{ id: string; uri: string; signature: string }>) =>
    call<void>("setFolderChecks", { folders }),
  thumbnail: async (uri: string, mime: string) =>
    (await call<{ jpeg?: string }>("thumbnail", { uri, mime })).jpeg ?? null,
};

export type AndroidBridge = typeof androidBridge;

/** Calls `handler` for every event from native code. Returns a function that stops listening. */
export async function onNativeEvent(handler: (event: NativeEvent) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<NativeEvent>("teledrive-native", (event) => handler(event.payload));
}
