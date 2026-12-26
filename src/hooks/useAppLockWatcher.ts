import { useEffect, useRef } from "react";
import { onAppVisibilityChange } from "@/lib/native/appVisibility";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { readBackgroundLock } from "@/lib/secure/backgroundLock";
import { useAppLockStore } from "@/stores/appLockStore";

/**
 * Global lifecycle and idle timer watcher for TeleDrive App Lock.
 *
 * Automatically locks the application when:
 * 1. User is idle for longer than `autoLockMinutes`
 * 2. Window is blurred or minimized (if `lockOnMinimize` is enabled)
 * 3. User presses Cmd+L (macOS) or Ctrl+L (Windows/Linux)
 *
 * The lock only covers the screen. Uploads and Folder Sync go on behind it.
 */
export function useAppLockWatcher() {
  const enabled = useAppLockStore((s) => s.enabled);
  const isLocked = useAppLockStore((s) => s.isLocked);
  const autoLockMinutes = useAppLockStore((s) => s.autoLockMinutes);
  const lockOnMinimize = useAppLockStore((s) => s.lockOnMinimize);
  const privacyShield = useAppLockStore((s) => s.privacyShield);
  const lockNow = useAppLockStore((s) => s.lockNow);

  const lastActivityRef = useRef<number>(Date.now());

  // Idle timer check
  useEffect(() => {
    if (!enabled || isLocked || autoLockMinutes <= 0) return;

    const timeoutMs = autoLockMinutes * 60 * 1000;

    const interval = setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= timeoutMs) {
        lockNow();
      }
    }, 5000); // Check every 5 seconds

    return () => clearInterval(interval);
  }, [enabled, isLocked, autoLockMinutes, lockNow]);

  // User activity listeners to reset idle timer
  useEffect(() => {
    if (!enabled || isLocked) return;

    let throttled = false;
    const handleActivity = () => {
      if (throttled) return;
      throttled = true;
      lastActivityRef.current = Date.now();
      setTimeout(() => {
        throttled = false;
      }, 1000);
    };

    window.addEventListener("mousemove", handleActivity, { passive: true });
    window.addEventListener("mousedown", handleActivity, { passive: true });
    window.addEventListener("keydown", handleActivity, { passive: true });
    window.addEventListener("touchstart", handleActivity, { passive: true });
    window.addEventListener("scroll", handleActivity, { passive: true });

    return () => {
      window.removeEventListener("mousemove", handleActivity);
      window.removeEventListener("mousedown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
      window.removeEventListener("touchstart", handleActivity);
      window.removeEventListener("scroll", handleActivity);
    };
  }, [enabled, isLocked]);

  // Window blur / minimize listener
  useEffect(() => {
    const shouldLockOnBlur = lockOnMinimize || autoLockMinutes === 0;
    if (!enabled || isLocked || !shouldLockOnBlur) return;

    const handleBlur = () => {
      lockNow();
    };

    window.addEventListener("blur", handleBlur);
    const stopVisibility = onAppVisibilityChange((visible) => {
      if (!visible) lockNow();
    });
    return () => {
      window.removeEventListener("blur", handleBlur);
      stopVisibility();
    };
  }, [enabled, isLocked, lockOnMinimize, autoLockMinutes, lockNow]);

  // Cover the page only after it has been on screen and then actually hidden.
  // A WebView often has no focus during startup; treating that as "background" blurred the login.
  useEffect(() => {
    let seenVisible = document.visibilityState === "visible";
    const shouldCover = () => {
      if (document.visibilityState === "visible") {
        seenVisible = true;
        return false;
      }
      if (!seenVisible || document.visibilityState !== "hidden") return false;
      const lock = useAppLockStore.getState();
      return readBackgroundLock() || (lock.enabled && lock.privacyShield);
    };
    const apply = () => {
      document.documentElement.classList.toggle("teledrive-privacy-shield", shouldCover());
    };
    const syncNative = () => {
      if (!hasAndroidBridge()) return;
      void androidBridge.setBackgroundLock(readBackgroundLock()).catch(() => {});
    };
    apply();
    syncNative();
    window.addEventListener("blur", apply);
    window.addEventListener("focus", apply);
    document.addEventListener("visibilitychange", apply);
    window.addEventListener("teledrive-background-lock", apply);
    window.addEventListener("teledrive-background-lock", syncNative);
    const stopVisibility = onAppVisibilityChange(() => apply());
    return () => {
      window.removeEventListener("blur", apply);
      window.removeEventListener("focus", apply);
      document.removeEventListener("visibilitychange", apply);
      window.removeEventListener("teledrive-background-lock", apply);
      window.removeEventListener("teledrive-background-lock", syncNative);
      stopVisibility();
      document.documentElement.classList.remove("teledrive-privacy-shield");
    };
  }, [enabled, privacyShield]);

  // Global keyboard shortcut: Cmd+L (Mac) / Ctrl+L (Win/Linux)
  useEffect(() => {
    if (!enabled || isLocked) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Check Cmd+L on macOS or Ctrl+L on Windows/Linux
      const isMac = navigator.platform.toUpperCase().includes("MAC");
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier && e.key.toLowerCase() === "l") {
        e.preventDefault();
        lockNow();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, isLocked, lockNow]);
}
