/**
 * Whether the user can see the app.
 *
 * While uploads run on Android, the page is deliberately kept "visible" for the WebView so that it is
 * not slowed down (see TransferWebViewHost.kt). `document.visibilityState` then says nothing about the
 * user, so code that cares about the user asks here instead.
 */
type Listener = (visible: boolean) => void;

const listeners = new Set<Listener>();
let nativeForeground: boolean | null = null;
let watchingDocument = false;

function documentIsVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

export function isAppVisible(): boolean {
  return nativeForeground ?? documentIsVisible();
}

function notify(): void {
  const visible = isAppVisible();
  for (const listener of [...listeners]) listener(visible);
}

/** Called with Android's own lifecycle, which wins over what the document reports. */
export function setNativeForeground(foreground: boolean): void {
  const before = isAppVisible();
  nativeForeground = foreground;
  if (before !== foreground) notify();
}

export function onAppVisibilityChange(listener: Listener): () => void {
  listeners.add(listener);
  if (!watchingDocument && typeof document !== "undefined") {
    watchingDocument = true;
    document.addEventListener("visibilitychange", () => {
      if (nativeForeground === null) notify();
    });
  }
  return () => listeners.delete(listener);
}

export function resetAppVisibilityForTests(): void {
  listeners.clear();
  nativeForeground = null;
}
