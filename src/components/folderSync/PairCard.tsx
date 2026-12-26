import { useState } from "react";
import { useTranslation } from "react-i18next";
import DestinationPicker from "@/components/folderSync/DestinationPicker";
import { isAndroidFolder } from "@/lib/folderSync/localTree";
import {
  changeDestination,
  pausePair,
  reconnectSource,
  recreateDestination,
  removePair,
  resumePair,
} from "@/lib/folderSync/pairActions";
import type { FolderPair } from "@/lib/folderSync/types";
import type { PairRuntime, PairStatus } from "@/lib/folderSync/store";
import { folderSyncRunner } from "@/lib/folderSync/wiring";
import { folderName, percentDone, statusTone, type StatusTone } from "@/lib/folderSync/presentation";
import { logger } from "@/lib/logger";
import { hasAndroidBridge } from "@/lib/native/androidBridge";

const TONE_CLASS: Record<StatusTone, string> = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  busy: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  attention: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  problem: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300",
  idle: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300",
};

/** Statuses that need a sentence of explanation, not only a label. */
const HINT_STATUSES: ReadonlySet<PairStatus> = new Set<PairStatus>([
  "permissionNeeded",
  "sourceMissing",
  "destinationUnavailable",
  "destinationMissing",
  "unsupported",
  "rateLimited",
  "error",
]);
/** The phone folder has to be chosen again. */
const SOURCE_LOST: ReadonlySet<PairStatus> = new Set<PairStatus>(["permissionNeeded", "sourceMissing", "unsupported"]);

const PRIMARY = "rounded-full bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40";
const SECONDARY =
  "rounded-full border border-slate-300 dark:border-white/[0.12] px-3 py-1.5 text-xs font-medium disabled:opacity-40";

function formatTime(ms: number | null, never: string): string {
  return ms ? new Date(ms).toLocaleString() : never;
}

export default function PairCard({ pair, runtime }: { pair: FolderPair; runtime: PairRuntime }) {
  const { t } = useTranslation("folderSync");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isChoosingDestination, setIsChoosingDestination] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const tone = statusTone(runtime.status);
  const busy = tone === "busy";
  const current = runtime.current;
  const isSourceLost = SOURCE_LOST.has(runtime.status);
  const isDestinationLost = runtime.status === "destinationMissing";
  const isWaitingForFiles = pair.enabled && (runtime.status === "upToDate" || runtime.status === "idle");
  const counts = [
    { key: "queued", value: runtime.counts.pending },
    { key: "uploaded", value: runtime.counts.uploaded },
    { key: "unchanged", value: runtime.counts.unchanged },
    { key: "skipped", value: runtime.counts.skipped },
    { key: "failed", value: runtime.counts.failed },
  ];

  /** Runs an action that can be refused, and shows why. */
  const run = async (action: () => Promise<{ ok: boolean; reason?: string } | null | void>) => {
    setActionError(null);
    setIsWorking(true);
    try {
      const result = await action();
      if (result && !result.ok) setActionError(t(`form.reason.${result.reason}`));
    } catch (err) {
      logger.warn("[folderSync] action failed:", err);
      setActionError(t("card.actionFailed"));
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <article className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.03] p-4 space-y-3">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="truncate text-sm font-semibold">{folderName(pair.sourceLabel) || pair.sourceLabel}</h3>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {t("card.from")}: {isAndroidFolder(pair.sourceUri) ? pair.sourceLabel : pair.sourceUri}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {t("card.to")}: {pair.targetFolderPath}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.7rem] font-medium ${TONE_CLASS[tone]}`}>
          {t(`status.${runtime.status}`)}
        </span>
      </header>

      {current && (
        <div className="space-y-1">
          <div className="flex justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
            <span className="truncate">{t("card.current", { name: folderName(current.fileName) })}</span>
            <span className="shrink-0 tabular-nums">{t("card.left", { count: runtime.counts.pending })}</span>
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentDone(current.sent, current.total)}
            className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"
          >
            <div
              className="h-full bg-blue-600 transition-[width] duration-300"
              style={{ width: `${percentDone(current.sent, current.total)}%` }}
            />
          </div>
        </div>
      )}

      <dl className="grid grid-cols-5 gap-2 text-center">
        {counts.map((c) => (
          <div key={c.key} className="min-w-0 rounded-lg bg-slate-50 dark:bg-white/[0.04] px-1 py-2">
            <dt className="text-[0.62rem] leading-tight text-slate-500 dark:text-slate-400">{t(`counts.${c.key}`)}</dt>
            <dd className="text-sm font-semibold tabular-nums">{c.value}</dd>
          </div>
        ))}
      </dl>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        {t("card.lastSuccess")}: {formatTime(runtime.lastSuccessAt, t("card.never"))}
        {" · "}
        {t("card.lastScan")}: {formatTime(runtime.lastScanAt, t("card.never"))}
      </p>

      {isWaitingForFiles && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t(`watch.${runtime.watch ?? "checks"}`)}</p>
      )}
      {runtime.counts.skipped > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t("card.skippedHint")}</p>
      )}
      {HINT_STATUSES.has(runtime.status) && (
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {t(runtime.status === "unsupported" && hasAndroidBridge() ? "hint.unsupportedAndroid" : `hint.${runtime.status}`)}
        </p>
      )}
      {runtime.lastError && !isSourceLost && (
        <p className="break-words text-xs text-rose-700 dark:text-rose-300">
          {t("card.lastError")}: {runtime.lastError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
          {actionError}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {isSourceLost && (
          <button type="button" disabled={isWorking} onClick={() => void run(() => reconnectSource(pair))} className={PRIMARY}>
            {t("card.reconnect")}
          </button>
        )}
        {isDestinationLost && (
          <>
            <button type="button" disabled={isWorking} onClick={() => void run(() => recreateDestination(pair))} className={PRIMARY}>
              {t("card.recreate")}
            </button>
            <button type="button" disabled={isWorking} onClick={() => setIsChoosingDestination(true)} className={SECONDARY}>
              {t("card.chooseDestination")}
            </button>
          </>
        )}
        <button
          type="button"
          disabled={!pair.enabled || busy}
          onClick={() => void folderSyncRunner.runPair(pair.id, "manual")}
          className={isSourceLost || isDestinationLost ? SECONDARY : PRIMARY}
        >
          {t("card.syncNow")}
        </button>
        <button type="button" onClick={() => (pair.enabled ? pausePair(pair.id) : resumePair(pair.id))} className={SECONDARY}>
          {pair.enabled ? t("card.pause") : t("card.resume")}
        </button>
        {runtime.counts.failed > 0 && !busy && (
          <button type="button" onClick={() => void folderSyncRunner.runPair(pair.id, "retry")} className={SECONDARY}>
            {t("card.retry")}
          </button>
        )}
        {confirmRemove ? (
          <>
            <button
              type="button"
              onClick={() => void run(() => removePair(pair))}
              className="rounded-full bg-rose-600 px-3 py-1.5 text-xs font-medium text-white"
            >
              {t("card.removeConfirm")}
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)} className={SECONDARY}>
              {t("card.cancel")}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className={`${SECONDARY} text-rose-700 dark:text-rose-300`}
          >
            {t("card.remove")}
          </button>
        )}
      </div>
      {confirmRemove && <p className="text-xs text-slate-500 dark:text-slate-400">{t("card.removeBody")}</p>}

      {isChoosingDestination && (
        <DestinationPicker
          initialPath="/"
          onClose={() => setIsChoosingDestination(false)}
          onChoose={(path) => {
            setIsChoosingDestination(false);
            void run(async () => changeDestination(pair, path));
          }}
        />
      )}
    </article>
  );
}
