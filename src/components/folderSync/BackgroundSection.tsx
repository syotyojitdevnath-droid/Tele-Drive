import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFolderSyncStore } from "@/lib/folderSync/store";
import { logger } from "@/lib/logger";
import { androidBridge, type NotificationState } from "@/lib/native/androidBridge";
import { onAppVisibilityChange } from "@/lib/native/appVisibility";
import { cn } from "@/lib/utils";

const LINK = "font-medium text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)] underline underline-offset-2";

/** What Folder Sync does while TeleDrive is not on the screen. Android only. */
export default function BackgroundSection() {
  const { t } = useTranslation("folderSync");
  const keepWatching = useFolderSyncStore((s) => s.keepWatching);
  const isWatchingAllowed = useFolderSyncStore((s) => s.isWatchingAllowed);
  const setKeepWatching = useFolderSyncStore((s) => s.setKeepWatching);
  const [notifications, setNotifications] = useState<NotificationState | null>(null);

  const refresh = useCallback(() => {
    void androidBridge
      .notificationStatus()
      .then(setNotifications)
      .catch((err) => logger.debug("[folderSync] notification status is not available:", err));
  }, []);
  useEffect(() => {
    refresh();
    // The user may come back from Android's settings.
    return onAppVisibilityChange((visible) => {
      if (visible) refresh();
    });
  }, [refresh]);

  const allowNotifications = async () => {
    try {
      if (notifications?.canAsk) setNotifications(await androidBridge.requestNotifications());
      else await androidBridge.openAppSettings();
    } catch (err) {
      logger.warn("[folderSync] could not change the notification permission:", err);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.03] p-4 space-y-3">
      <h2 className="text-sm font-semibold">{t("background.title")}</h2>
      <p className="text-xs text-slate-600 dark:text-slate-300">{t("background.default")}</p>

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p id="keep-watching-label" className="text-sm font-medium">
            {t("background.keepWatching")}
          </p>
          <p id="keep-watching-text" className="text-xs text-slate-500 dark:text-slate-400">
            {t("background.keepWatchingText")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={keepWatching}
          aria-labelledby="keep-watching-label"
          aria-describedby="keep-watching-text"
          onClick={() => setKeepWatching(!keepWatching)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out",
            keepWatching ? "bg-[color:var(--c-0B57D0)]" : "bg-slate-300 dark:bg-white/20",
          )}
        >
          <span
            className={cn(
              "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[color:var(--c-surface)] shadow-sm transition duration-200 ease-in-out",
              keepWatching ? "translate-x-5" : "translate-x-0",
            )}
          />
        </button>
      </div>

      {keepWatching && isWatchingAllowed === false && (
        <p className="text-xs text-amber-800 dark:text-amber-300">{t("background.stopped")}</p>
      )}
      {notifications && !notifications.allowed && (
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {t("background.notificationsOff")}{" "}
          <button type="button" className={LINK} onClick={() => void allowNotifications()}>
            {t(notifications.canAsk ? "background.allowNotifications" : "background.openSettings")}
          </button>
        </p>
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {t("background.battery")}{" "}
        <button
          type="button"
          className={LINK}
          onClick={() =>
            void androidBridge
              .openAppSettings()
              .catch((err) => logger.warn("[folderSync] could not open the app settings:", err))
          }
        >
          {t("background.openSettings")}
        </button>
      </p>
    </section>
  );
}
