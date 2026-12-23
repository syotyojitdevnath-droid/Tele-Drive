/**
 * Headless orchestrator for the multi-device Remote Sync loop.
 *
 * Mounted once at the App root (post-auth). Manages the lifecycle of:
 *   - `startRemoteSync` / `stopRemoteSync` based on auth and bootstrap
 *   - the Remote Sync polling cadence (`setRemoteSyncInterval`)
 *   - resuming uploads that were queued while the index was loading
 *
 * Renders nothing. All state lives in module-scoped vars inside remoteSync.ts.
 * Folder Sync and the saved upload queue run from BackgroundServices.
 *
 * NOTE: Multi-device sync is now available to all authenticated users.
 * Plan checks have been removed — TeleDrive is a free application.
 */
import { useEffect } from "react";
import { logger } from "@/lib/logger";
import { useAuthStore } from "@/stores/authStore";
import { useFileStore } from "@/stores/fileStore";
import { useUIStore } from "@/stores/uiStore";
import {
  setRemoteSyncInterval,
  startRemoteSync,
  stopRemoteSync,
} from "@/lib/sync/remoteSync";
import { getStorageChannelId } from "@/lib/telegram/channelManager";

export default function RemoteSyncOrchestrator(): null {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const indexLoadState = useFileStore((s) => s.indexLoadState);
  const bootstrapComplete = useFileStore((s) => s.bootstrapComplete);
  const syncIntervalMs = useUIStore((s) => s.syncIntervalMs);

  // Keep the remote sync loop's polling cadence synchronized with user settings.
  useEffect(() => {
    setRemoteSyncInterval(syncIntervalMs);
  }, [syncIntervalMs]);

  // Start the remote sync loop only when the index is complete/writable; stop while it is
  // loading or incomplete (independent reads would otherwise race an unknown base).
  // Multi-device sync is now available to ALL authenticated users.
  useEffect(() => {
    if (!isAuthenticated || indexLoadState !== "ready" || !bootstrapComplete) {
      stopRemoteSync();
      return;
    }

    let cancelled = false;
    let retryHandle: ReturnType<typeof setTimeout> | null = null;

    async function tryStart(): Promise<void> {
      if (cancelled) return;
      try {
        const phone = useAuthStore.getState().phoneNumber;
        const channelId = await getStorageChannelId(phone);
        if (cancelled) return;
        if (channelId) {
          startRemoteSync(channelId, useUIStore.getState().syncIntervalMs);
        }
      } catch (err) {
        logger.warn(
          "[RemoteSyncOrchestrator] channel id not ready, retrying in 2s:",
          err,
        );
        retryHandle = setTimeout(tryStart, 2000);
      }
    }

    void tryStart();

    return () => {
      cancelled = true;
      if (retryHandle) clearTimeout(retryHandle);
      stopRemoteSync();
    };
  }, [isAuthenticated, indexLoadState, bootstrapComplete]);

  // Resume uploads that were queued while discovery was still loading or incomplete.
  // processQueue leaves them pending by design.
  useEffect(() => {
    if (!isAuthenticated || indexLoadState !== "ready" || !bootstrapComplete) return;
    void import("@/lib/upload/uploadManager")
      .then((mod) => mod.processQueue())
      .catch((err) => logger.warn("[RemoteSyncOrchestrator] upload resume failed:", err));
  }, [isAuthenticated, indexLoadState, bootstrapComplete]);

  return null;
}
