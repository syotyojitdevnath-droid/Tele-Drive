/**
 * Hides the app surface in the recents list without stopping uploads or Folder Sync.
 * Stored on its own so it does not depend on App Lock being enabled.
 */
const KEY = "teledrive-background-lock";

export function readBackgroundLock(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeBackgroundLock(enabled: boolean): void {
  try {
    localStorage.setItem(KEY, enabled ? "1" : "0");
  } catch {
    // The in-memory listeners still apply for this session.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("teledrive-background-lock", { detail: enabled }));
  }
}
