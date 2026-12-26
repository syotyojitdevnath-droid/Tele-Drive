import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { clearThumbnailMemoryCache } from "@/lib/files/thumbnails";
import { logger } from "@/lib/logger";
import { isWebRuntime } from "@/lib/runtime/bridge";
import { getErrorMessage } from "@/lib/utils";

const toMegabytes = (bytes: number): string => {
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
};

/** Shows how much space previews take on this device and removes them on request. */
export function CacheCard() {
  const { t } = useTranslation("settings");
  const [bytes, setBytes] = useState<number | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const measure = useCallback(async () => {
    try {
      setBytes(await invoke<number>("preview_cache_usage"));
    } catch (error) {
      logger.warn("[CacheCard] Could not measure the cache:", error);
    }
  }, []);

  useEffect(() => {
    if (!isWebRuntime()) void measure();
  }, [measure]);

  const clear = async () => {
    setIsClearing(true);
    try {
      const freed = await invoke<number>("clear_preview_cache");
      clearThumbnailMemoryCache();
      toast.success(t("storage.cache.cleared", { size: `${toMegabytes(freed)} MB` }));
    } catch (error) {
      toast.error(getErrorMessage(error, t("storage.cache.failed")));
    } finally {
      await measure();
      setIsClearing(false);
    }
  };

  if (isWebRuntime()) return null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-[color:var(--c-surface)] px-4 py-3.5 dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)]">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          {t("storage.cache.title")}
          {bytes !== null && (
            <span className="ml-2 text-xs font-normal text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
              {toMegabytes(bytes)} MB
            </span>
          )}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
          {t("storage.cache.description")}
        </p>
      </div>
      <button
        type="button"
        disabled={isClearing || !bytes}
        onClick={() => void clear()}
        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[color:var(--c-444746)] hover:bg-[color:var(--c-F0F4F9)] disabled:opacity-40 dark:text-[color:var(--c-C4C7C5)] dark:hover:bg-white/[0.06]"
      >
        {isClearing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {t("storage.cache.clear")}
      </button>
    </div>
  );
}
