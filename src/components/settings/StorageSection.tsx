import { useState, useCallback } from "react";
import { logger } from "@/lib/logger";
import { RefreshCw, Loader2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { useFileStore } from "@/stores/fileStore";
import { useUIStore, type SyncIntervalMs } from "@/stores/uiStore";
import { loadIndexOutcome } from "@/lib/storage/metadataStore";
import { runSyncTickOnce } from "@/lib/sync/remoteSync";
import { retryIndexDiscovery } from "@/lib/telegram/bootstrap";
import { useRecoveryStore } from "@/stores/recoveryStore";
import { getSecret, VAULT_KEY_CHANNEL_ID, channelIdKey } from "@/lib/secure/vault";
import { useAuthStore } from "@/stores/authStore";
import { cn, getErrorMessage } from "@/lib/utils";
import { toast } from "sonner";
import { CacheCard } from "./CacheCard";

function formatBytes(bytes: number): string {
  if (!bytes || !isFinite(bytes) || bytes <= 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
  return `${value} ${sizes[i]}`;
}

function safeSize(raw: unknown): number {
  if (raw == null) return 0;
  const n = Number(raw);
  return isFinite(n) && n >= 0 ? n : 0;
}

export default function StorageSection() {
  const { t } = useTranslation("settings");
  const files = useFileStore((state) => state.files);
  const setFiles = useFileStore((state) => state.setFiles);
  const indexQueueState = useFileStore((state) => state.indexQueueState);
  const indexQueueRetryInSec = useFileStore(
    (state) => state.indexQueueRetryInSec
  );
  const phoneNumber = useAuthStore((state) => state.phoneNumber);
  const syncIntervalMs = useUIStore((state) => state.syncIntervalMs);
  const setSyncIntervalMs = useUIStore((state) => state.setSyncIntervalMs);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const openRecovery = useRecoveryStore((s) => s.openFor);

  const activeFiles = files.filter((f) => !f.trashed && f.mime !== "inode/directory");
  const activeFolders = files.filter((f) => !f.trashed && f.mime === "inode/directory");
  const trashedItems = files.filter((f) => f.trashed);

  const totalSizeBytes = activeFiles.reduce((acc, f) => acc + safeSize(f.size), 0);
  const formattedSize = formatBytes(totalSizeBytes);

  const handleRecalculate = useCallback(async () => {
    setIsRefreshing(true);
    try {
      let channelId: string | null = null;
      if (phoneNumber) {
        channelId = await getSecret(channelIdKey(phoneNumber));
      }
      if (!channelId) {
        channelId = await getSecret(VAULT_KEY_CHANNEL_ID);
      }
      if (!channelId) {
        toast.error(t("storage.toasts.channelNotInitialised"));
        return;
      }
      const outcome = await loadIndexOutcome(channelId);
      if (outcome.status !== "ready") {
        retryIndexDiscovery(channelId);
        toast.error(t("storage.toasts.indexIncomplete"));
        return;
      }
      let freshFiles = outcome.files;
      try {
        const { syncOfflineStatusWithDisk } = await import("@/lib/storage/offlineStorage");
        freshFiles = await syncOfflineStatusWithDisk(freshFiles);
      } catch (err) {
        logger.warn("[StorageSection] Failed to sync offline status with disk:", err);
      }
      setFiles(freshFiles);
      toast.success(t("storage.toasts.refreshed"));
    } catch (err: unknown) {
      logger.error("[StorageSection] Recalculate failed:", err);
      toast.error(getErrorMessage(err, t("storage.toasts.refreshFailed")));
    } finally {
      setIsRefreshing(false);
    }
  }, [setFiles, phoneNumber, t]);

  const handleOpenRecovery = useCallback(async () => {
    let channelId: string | null = null;
    if (phoneNumber) {
      channelId = await getSecret(channelIdKey(phoneNumber));
    }
    if (!channelId) {
      channelId = await getSecret(VAULT_KEY_CHANNEL_ID);
    }
    if (!channelId) {
      toast.error(t("storage.toasts.channelNotInitialised"));
      return;
    }
    openRecovery(channelId);
  }, [openRecovery, phoneNumber, t]);

  const handleSyncNow = useCallback(async () => {
    setIsSyncingNow(true);
    try {
      let channelId: string | null = null;
      if (phoneNumber) {
        channelId = await getSecret(channelIdKey(phoneNumber));
      }
      if (!channelId) {
        channelId = await getSecret(VAULT_KEY_CHANNEL_ID);
      }
      if (!channelId) {
        toast.error(t("storage.toasts.channelNotInitialised"));
        return;
      }
      const changed = await runSyncTickOnce(channelId);
      toast.success(
        changed
          ? t("storage.sync.syncedChanges", "Synced")
          : t("storage.sync.upToDate", "Already up to date"),
      );
    } catch (err: unknown) {
      logger.error("[StorageSection] Manual sync failed:", err);
      toast.error(
        err instanceof Error
          ? err.message
          : t("storage.toasts.refreshFailed"),
      );
    } finally {
      setIsSyncingNow(false);
    }
  }, [phoneNumber, t]);

  const syncOptions: { value: SyncIntervalMs; label: string }[] = [
    { value: 15000, label: t("storage.sync.every15s", "15s") },
    { value: 30000, label: t("storage.sync.every30s", "30s") },
    { value: 60000, label: t("storage.sync.every60s", "1m") },
    { value: 300000, label: t("storage.sync.every5m", "5m") },
    { value: 0, label: t("storage.sync.manual", "Off") },
  ];

  return (
    <div className="space-y-5 select-none">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          {t("storage.title")}
        </h2>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          {t("storage.description")}
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-[color:var(--c-surface)] dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)]">
        <div className="px-4 pb-4 pt-5">
          {isRefreshing ? (
            <span className="flex items-center gap-2 text-sm text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("storage.calculating")}
            </span>
          ) : (
            <p className="text-[2rem] font-semibold leading-none tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
              {formattedSize}
            </p>
          )}
          <p className="mt-2 text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
            {t("storage.totalUsed")}
            <span className="px-1.5">·</span>
            {t("storage.ofUnlimited")}
          </p>
        </div>

        <div className="grid grid-cols-3 border-t border-slate-200/70 dark:border-white/[0.06]">
          {[
            { label: t("storage.stats.files"), value: activeFiles.length },
            { label: t("storage.stats.folders"), value: activeFolders.length },
            { label: t("storage.stats.trash"), value: trashedItems.length },
          ].map((stat) => (
            <div key={stat.label} className="px-4 py-3">
              <p className="text-lg font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
                {isRefreshing ? "…" : stat.value}
              </p>
              <p className="mt-0.5 text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
                {stat.label}
              </p>
            </div>
          ))}
        </div>

        <div className="flex gap-2 border-t border-slate-200/70 px-4 py-3 dark:border-white/[0.06]">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={handleRecalculate}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[color:var(--c-F0F4F9)] px-3 text-xs font-medium text-[color:var(--c-1F1F1F)] disabled:opacity-60 dark:bg-white/[0.06] dark:text-[color:var(--c-E3E3E3)]"
          >
            {isRefreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {isRefreshing ? t("storage.recalculating") : t("storage.recalculate")}
          </button>
          <button
            type="button"
            onClick={handleOpenRecovery}
            className="inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-xs font-medium text-[color:var(--c-444746)] hover:bg-[color:var(--c-F0F4F9)] dark:text-[color:var(--c-C4C7C5)] dark:hover:bg-white/[0.06]"
          >
            {t("storage.recovery.button")}
          </button>
        </div>

        {(indexQueueState === "saving" ||
          (indexQueueState === "retrying" && indexQueueRetryInSec > 0)) && (
          <p role="status" aria-live="polite" className="px-4 pb-3 text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
            {indexQueueState === "retrying"
              ? t("storage.indexSave.retrying", { seconds: indexQueueRetryInSec })
              : t("storage.indexSave.saving")}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-[color:var(--c-surface)] px-4 py-4 dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
              {t("storage.sync.title", "Sync")}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
              {t("storage.sync.description", "How often this device checks for changes.")}
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncingNow}
            onClick={handleSyncNow}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[color:var(--c-0B57D0)] disabled:opacity-60 dark:text-[color:var(--c-8AB4F8)]"
          >
            {isSyncingNow && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("storage.sync.syncNow", "Sync")}
          </button>
        </div>

        <div
          role="radiogroup"
          aria-label={t("storage.sync.title", "Sync")}
          className="mt-3 grid grid-cols-5 gap-1 rounded-xl bg-[color:var(--c-F0F4F9)] p-1 dark:bg-[#101114]"
        >
          {syncOptions.map((option) => {
            const selected = syncIntervalMs === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setSyncIntervalMs(option.value)}
                className={cn(
                  "h-8 cursor-pointer rounded-lg text-xs font-medium",
                  selected
                    ? "bg-[color:var(--c-surface)] text-[color:var(--c-0B57D0)] shadow-sm dark:bg-[#1C1E22] dark:text-[color:var(--c-A8C7FA)]"
                    : "text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]"
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <CacheCard />

      <p className="text-xs leading-relaxed text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
        {t("storage.info.noLimit")}{" "}
        <Trans t={t} i18nKey="storage.info.fileLimits" components={{ strong: <strong className="font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]" /> }} />
      </p>
    </div>
  );
}
