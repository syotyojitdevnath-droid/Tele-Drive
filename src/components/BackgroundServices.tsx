/**
 * Everything that sends files while the user does something else: the upload queue, Folder Sync and
 * their connection to Android. Mounted once at the app root, so it does not depend on the open screen.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import NotificationPermissionDialog from "@/components/transfers/NotificationPermissionDialog";
import { startFolderSyncTriggers } from "@/lib/folderSync/triggers";
import { logger } from "@/lib/logger";
import { androidBridge, hasAndroidBridge, type TransferRoute } from "@/lib/native/androidBridge";
import { requestTransferPanel } from "@/lib/transfers/panel";
import { startTransferServices } from "@/lib/transfers/wiring";
import { restoreDurableQueue, startDurableQueue } from "@/lib/upload/durableQueue";
import { processQueue } from "@/lib/upload/uploadManager";
import { useAuthStore } from "@/stores/authStore";
import { useFileStore } from "@/stores/fileStore";

export default function BackgroundServices() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isDriveReady = useFileStore((s) => s.indexLoadState === "ready" && s.bootstrapComplete);
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "en";

  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    if (!hasAndroidBridge()) return;
    void androidBridge
      .configure(language)
      .catch((err) => logger.warn("[background] could not set the notification language:", err));
  }, [language]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const openRoute = (route: TransferRoute) => {
      navigateRef.current(route === "folder-sync" ? "/drive/folder-sync" : "/drive/my-drive");
      if (route === "transfers") requestTransferPanel();
    };
    return startTransferServices(openRoute);
  }, [isAuthenticated]);

  // Unfinished uploads are saved as soon as the user is signed in, and continue once the drive is loaded.
  const savingRef = useRef<Promise<() => void> | null>(null);
  useEffect(() => {
    if (!isAuthenticated) return;
    const saving = startDurableQueue();
    savingRef.current = saving;
    saving.catch((err) => logger.warn("[background] upload list cannot be saved:", err));
    return () => {
      savingRef.current = null;
      void saving.then((stop) => stop()).catch(() => {});
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !isDriveReady) return;
    let isStopped = false;
    void (savingRef.current ?? Promise.resolve())
      .then(() => restoreDurableQueue())
      .then(() => (isStopped ? undefined : processQueue()))
      .catch((err) => logger.warn("[background] could not continue the saved uploads:", err));
    const stopFolderSync = startFolderSyncTriggers();
    return () => {
      isStopped = true;
      stopFolderSync();
    };
  }, [isAuthenticated, isDriveReady]);

  return <NotificationPermissionDialog />;
}
