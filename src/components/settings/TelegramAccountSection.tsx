import { useState, useEffect } from "react";
import { logger } from "@/lib/logger";
import { Trans, useTranslation } from "react-i18next";
import { RefreshCw, Copy, Check } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import {
  deleteSecret,
  getSecret,
  VAULT_KEY_SESSION,
  VAULT_KEY_CHANNEL_ID,
  channelIdKey,
} from "@/lib/secure/vault";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { cn } from "@/lib/utils";

export default function TelegramAccountSection() {
  const { t } = useTranslation("settings");
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const phoneNumber = useAuthStore((state) => state.phoneNumber);
  const logout = useAuthStore((state) => state.logout);

  const [channelId, setChannelId] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyChannelId = () => {
    if (!channelId) return;
    navigator.clipboard.writeText(channelId);
    setCopiedId(true);
    toast.success(t("account.toasts.channelIdCopied"));
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleSyncNow = async () => {
    if (!channelId || isSyncing) return;
    setIsSyncing(true);
    try {
      const { runSyncTickOnce } = await import("@/lib/sync/remoteSync");
      const changed = await runSyncTickOnce(channelId);
      if (changed) {
        toast.success(t("account.toasts.syncSuccess"));
      } else {
        toast.info(t("account.toasts.alreadyUpToDate"));
      }
    } catch (err: any) {
      toast.error(err?.message || t("account.toasts.syncFailed"));
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    async function loadChannel() {
      if (!phoneNumber) return;
      const phoneKey = channelIdKey(phoneNumber);
      let savedChannel = await getSecret(phoneKey);
      if (!savedChannel) {
        savedChannel = await getSecret(VAULT_KEY_CHANNEL_ID);
      }
      if (savedChannel) {
        setChannelId(savedChannel);
      }
    }
    if (isAuthenticated && phoneNumber) {
      loadChannel();
    }
  }, [isAuthenticated, phoneNumber]);

  const handleDisconnect = async () => {
    try {
      const { flushAllQueues } = await import("@/lib/storage/indexQueue");
      const flushResults = await flushAllQueues();
      const flushFailed = flushResults.filter((r) => r.status === "failed");
      if (flushFailed.length > 0) {
        logger.error("Index flush failed on logout:", flushFailed);
      }

      const { logoutTelegram } = await import("@/lib/telegram/logout");
      await logoutTelegram();

      await invoke("clear_session_only").catch((e: any) =>
        logger.warn("clear_session_only failed:", e)
      );

      await deleteSecret(VAULT_KEY_SESSION).catch(() => {});

      logout({ preserveCache: flushFailed.length > 0 });
      const { stopIndexRetries } = await import("@/lib/telegram/bootstrap");
      stopIndexRetries();
      const { useFileStore } = await import("@/stores/fileStore");
      useFileStore.setState({
        files: [],
        selectedIds: [],
        selectedIdsSet: new Set(),
        currentFolder: "/",
        bootstrapComplete: false,
        indexLoadState: "loading",
        indexLoadError: null,
      });

      toast.success(t("account.toasts.disconnected"));
      navigate("/auth");
    } catch (err) {
      logger.error("Failed to disconnect:", err);
      toast.error(t("account.toasts.disconnectFailed"));
    }
  };

  return (
    <div className="space-y-5 select-none">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          {t("account.title")}
        </h2>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          {t("account.description")}
        </p>
      </div>

      {!isAuthenticated ? (
        <div className="rounded-2xl border border-slate-200/80 px-5 py-8 text-center dark:border-white/[0.06]">
          <p className="text-sm font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
            {t("account.notConnected.title")}
          </p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
            {t("account.notConnected.description")}
          </p>
          <Button
            className="mt-4 h-9 cursor-pointer rounded-full border-0 bg-[color:var(--c-0B57D0)] px-5 text-xs font-medium text-white shadow-none hover:bg-[color:var(--c-0842A0)] dark:bg-[color:var(--c-1A73E8)] dark:hover:bg-[color:var(--c-1558B0)]"
            onClick={() => navigate("/auth")}
          >
            {t("account.notConnected.connect")}
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-[color:var(--c-surface)] dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)]">
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
                {phoneNumber}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {t("account.activeSession")}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              className="shrink-0 cursor-pointer text-xs font-medium text-rose-600 dark:text-rose-400"
            >
              {t("account.disconnect")}
            </button>
          </div>

          <div className="border-t border-slate-200/70 px-4 py-4 dark:border-white/[0.06]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
                  {t("account.channel.title")}
                </p>
                <p className="mt-1 text-sm font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
                  TeleDrive Storage
                </p>
                <p className="mt-0.5 truncate font-mono text-xs text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
                  {channelId || t("account.channel.loading")}
                </p>
              </div>
              {channelId && (
                <button
                  type="button"
                  onClick={handleCopyChannelId}
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[color:var(--c-444746)] hover:bg-[color:var(--c-F0F4F9)] dark:text-[color:var(--c-C4C7C5)] dark:hover:bg-white/[0.06]"
                  title={t("account.channel.copyId")}
                >
                  {copiedId ? (
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncNow}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--c-F0F4F9)] px-3 text-xs font-medium text-[color:var(--c-1F1F1F)] disabled:opacity-60 dark:bg-white/[0.06] dark:text-[color:var(--c-E3E3E3)]"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")} />
                {isSyncing ? t("account.syncing") : t("account.syncNow")}
              </button>
              <button
                type="button"
                onClick={() => setIsDialogOpen(true)}
                className="inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-xs font-medium text-[color:var(--c-444746)] hover:bg-[color:var(--c-F0F4F9)] dark:text-[color:var(--c-C4C7C5)] dark:hover:bg-white/[0.06]"
              >
                {t("account.switchChannel")}
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="text-xs leading-relaxed text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
        <Trans
          t={t}
          i18nKey="account.architecture"
          components={{ strong: <strong className="font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]" /> }}
        />
      </p>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200/90 bg-[color:var(--c-surface)] p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[color:var(--c-0E1015)] sm:rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-slate-900 dark:text-white">
              {t("account.switchDialog.title")}
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-600 dark:text-slate-300">
              {t("account.switchDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">
            <Trans t={t} i18nKey="account.switchDialog.warning" components={{ strong: <strong /> }} />
          </p>
          <DialogFooter className="mt-4 gap-2">
            <Button
              variant="outline"
              className="rounded-full text-xs font-medium"
              onClick={() => setIsDialogOpen(false)}
            >
              {t("account.switchDialog.cancel")}
            </Button>
            <Button
              className="cursor-pointer rounded-full border-0 bg-[color:var(--c-0B57D0)] text-xs font-medium text-white hover:bg-[color:var(--c-0842A0)] dark:bg-blue-600 dark:hover:bg-blue-500"
              onClick={async () => {
                setIsDialogOpen(false);
                try {
                  if (phoneNumber) {
                    await deleteSecret(channelIdKey(phoneNumber)).catch(() => {});
                  }
                  await deleteSecret(VAULT_KEY_CHANNEL_ID).catch(() => {});
                  setChannelId(null);
                  toast.success(t("account.toasts.channelReset"));
                } catch (err) {
                  logger.error("Failed to reset storage channel:", err);
                  toast.error(t("account.toasts.channelResetFailed"));
                }
              }}
            >
              {t("account.switchDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
