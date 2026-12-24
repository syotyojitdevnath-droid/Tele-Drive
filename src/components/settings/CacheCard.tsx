import { useCallback, useEffect, useState } from "react";
import { Eraser, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
      // The file list still points at pictures that are gone now.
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
    <div className="p-5 border border-slate-200/90 dark:border-white/[0.06] rounded-2xl bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-9 w-9 rounded-full bg-blue-500/10 dark:bg-blue-500/20 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)] flex items-center justify-center shrink-0">
          <Eraser className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
            {t("storage.cache.title")}
            {bytes !== null && <span className="ml-2 font-mono text-xs opacity-70">{toMegabytes(bytes)} MB</span>}
          </h3>
          <p className="text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
            {t("storage.cache.description")}
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={isClearing || !bytes}
        onClick={() => void clear()}
        className="rounded-full text-xs font-medium gap-1.5 h-8 px-3.5 cursor-pointer self-start sm:self-auto shrink-0"
      >
        {isClearing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {t("storage.cache.clear")}
      </Button>
    </div>
  );
}
