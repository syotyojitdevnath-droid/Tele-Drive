/**
 * Layout tokens shared by the drive shell, the file list, and Folder Sync.
 * The outer shell must not scroll, or the gallery window never moves.
 * The list itself keeps the old mobile-nav padding so the last row stays visible.
 */
export const DRIVE_MAIN_CLASS = "flex-1 min-h-0 flex flex-col overflow-hidden";

export const BROWSER_ROOT_CLASS = "flex flex-col h-full min-h-0";

export const BROWSER_SCROLL_PAD =
  "pb-[calc(var(--mobile-nav-height)+var(--safe-area-bottom,0px)+4.75rem)] md:pb-6";

export const FOLDER_SYNC_SCROLL_CLASS = "h-full min-h-0 overflow-y-auto";

export function layoutKeepsInnerScroll(): boolean {
  return (
    DRIVE_MAIN_CLASS.includes("overflow-hidden") &&
    !DRIVE_MAIN_CLASS.includes("overflow-y-auto") &&
    BROWSER_ROOT_CLASS.includes("min-h-0") &&
    BROWSER_SCROLL_PAD.includes("--mobile-nav-height") &&
    BROWSER_SCROLL_PAD.includes("md:pb-6") &&
    FOLDER_SYNC_SCROLL_CLASS.includes("min-h-0") &&
    FOLDER_SYNC_SCROLL_CLASS.includes("overflow-y-auto")
  );
}
