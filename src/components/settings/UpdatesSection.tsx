import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUpdateStore } from "@/stores/updateStore";
import { runtimeGetVersion } from "@/lib/runtime/bridge";
import { APP_VERSION } from "@/lib/telegram/config";
import { OFFICIAL_UPDATE_REPO, OFFICIAL_UPDATE_URL } from "@/lib/update/config";

function GithubMark(props: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={props.className} aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.7 7.7 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const card =
  "p-6 bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] border border-slate-200/90 dark:border-white/[0.06] rounded-2xl space-y-4 shadow-xs";

/** Settings card: locked official update source, auto-check, and a manual check. */
export default function UpdatesSection() {
  const { t } = useTranslation("settings");
  const autoCheck = useUpdateStore((s) => s.autoCheck);
  const checking = useUpdateStore((s) => s.checking);
  const error = useUpdateStore((s) => s.error);
  const available = useUpdateStore((s) => s.available);
  const lastCheckedAt = useUpdateStore((s) => s.lastCheckedAt);
  const setAutoCheck = useUpdateStore((s) => s.setAutoCheck);
  const check = useUpdateStore((s) => s.check);
  const [upToDate, setUpToDate] = useState(false);
  const [installed, setInstalled] = useState(APP_VERSION);

  useEffect(() => {
    void runtimeGetVersion(APP_VERSION).then(setInstalled);
  }, []);

  const onCheck = async () => {
    setUpToDate(false);
    const result = await check(true);
    if (result === "latest") setUpToDate(true);
  };

  return (
    <div className="space-y-6 select-none max-w-3xl">
      <div>
        <h3 className="text-base font-semibold">{t("updates.title")}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("updates.description")}</p>
      </div>
      <div className={card}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold">{t("updates.currentVersion")}</span>
          <span className="font-mono text-xs px-2.5 py-0.5 rounded-full border border-slate-200/80 dark:border-white/[0.1]">
            v{installed}
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-semibold">{t("updates.sourceLabel")}</div>
          <a
            href={OFFICIAL_UPDATE_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-xl border border-slate-200/80 dark:border-white/[0.08] px-3 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-white/[0.04]"
          >
            <GithubMark className="h-4 w-4 shrink-0" />
            <span className="font-mono text-xs">{OFFICIAL_UPDATE_REPO}</span>
          </a>
          <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
            {t("updates.lockedSource", "Update checks always use this official repository. It cannot be changed.")}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoCheck}
          onClick={() => setAutoCheck(!autoCheck)}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <span className="text-xs font-medium">{t("updates.auto")}</span>
          <span
            className={`h-6 w-11 rounded-full p-0.5 transition-colors ${autoCheck ? "bg-[color:var(--c-0B57D0)]" : "bg-slate-300 dark:bg-white/20"}`}
          >
            <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${autoCheck ? "translate-x-5" : ""}`} />
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={onCheck} disabled={checking} className="rounded-full gap-2 text-xs">
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {t("updates.check")}
          </Button>
          {upToDate && (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600">
              <CheckCircle2 className="h-4 w-4" /> {t("updates.latest")}
            </span>
          )}
          {available && (
            <button
              type="button"
              onClick={() => useUpdateStore.getState().openDialog()}
              className="text-xs font-semibold text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)] hover:underline cursor-pointer"
            >
              {t("updates.available", { version: available.version })}
            </button>
          )}
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
        {lastCheckedAt && (
          <p className="text-[0.6875rem] text-slate-400">{t("updates.lastChecked", { time: new Date(lastCheckedAt).toLocaleString() })}</p>
        )}
      </div>
    </div>
  );
}
