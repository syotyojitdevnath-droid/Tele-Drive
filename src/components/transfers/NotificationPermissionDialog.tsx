import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isFolderSyncSending, onFolderSyncActivity } from "@/lib/folderSync/activity";
import { logger } from "@/lib/logger";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { isAppVisible } from "@/lib/native/appVisibility";
import { useFileStore } from "@/stores/fileStore";

const ASKED_KEY = "teledrive-notifications-asked";

function wasAsked(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return true;
  }
}

function rememberAsked(): void {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // Without storage the question would come back on every start, so `wasAsked` answers yes then.
  }
}

/**
 * Asks for the notification permission once, when the first upload starts, and says what it is for.
 * Uploads work without it. The Folder Sync page offers it again.
 */
export default function NotificationPermissionDialog() {
  const { t } = useTranslation("drive");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hasAndroidBridge() || wasAsked()) return;
    let isDone = false;
    const stops: Array<() => void> = [];
    const stop = () => {
      isDone = true;
      stops.forEach((unsubscribe) => unsubscribe());
    };
    const check = () => {
      const isSending =
        isFolderSyncSending() || useFileStore.getState().uploadQueue.some((item) => item.status === "uploading");
      if (isDone || !isSending || !isAppVisible()) return;
      stop();
      void androidBridge
        .notificationStatus()
        .then(({ allowed, canAsk }) => {
          if (!allowed && canAsk) setOpen(true);
        })
        .catch((err) => logger.debug("[notifications] status is not available:", err));
    };
    stops.push(useFileStore.subscribe(check), onFolderSyncActivity(check));
    check();
    return stop;
  }, []);

  const answer = (allow: boolean) => {
    rememberAsked();
    setOpen(false);
    if (allow) {
      void androidBridge
        .requestNotifications()
        .catch((err) => logger.warn("[notifications] could not ask for permission:", err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && answer(false)}>
      <DialogContent className="max-w-md p-6 rounded-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-[color:var(--c-E8F0FE)] dark:bg-[color:var(--c-004A77)]/40">
              <Bell className="h-5 w-5 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)]" />
            </div>
            <DialogTitle className="text-base font-semibold text-left">{t("transfers.permission.title")}</DialogTitle>
          </div>
        </DialogHeader>
        <DialogDescription className="text-sm leading-relaxed text-left">
          {t("transfers.permission.body")} {t("transfers.permission.privacy")}
        </DialogDescription>
        <DialogFooter className="mt-2 gap-2 sm:gap-2">
          <Button variant="outline" className="rounded-full" onClick={() => answer(false)}>
            {t("transfers.permission.later")}
          </Button>
          <Button className="rounded-full" onClick={() => answer(true)}>
            {t("transfers.permission.allow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
