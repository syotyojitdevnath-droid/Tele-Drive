import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUpdateStore } from "@/stores/updateStore";
import { isValidRepo } from "@/lib/update/updateChecker";
import { runtimeGetVersion } from "@/lib/runtime/bridge";
import { APP_VERSION } from "@/lib/telegram/config";

const card =
  "p-6 bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] border border-slate-200/90 dark:border-white/[0.06] rounded-2xl space-y-4 shadow-xs";

/** Settings card: update source, auto-check toggle and a manual "Check for updates" button. */
export default function UpdatesSection() {
  const { t } = useTranslation("settings");
  const repo = useUpdateStore((s) => s.repo);
  const autoCheck = useUpdateStore((s) => s.autoCheck);
  const checking = useUpdateStore((s) => s.checking);
  const error = useUpdateStore((s) => s.error);
  const available = useUpdateStore((s) => s.available);
  const lastCheckedAt = useUpdateStore((s) => s.lastCheckedAt);
  const setRepo = useUpdateStore((s) => s.setRepo);
  const setAutoCheck = useUpdateStore((s) => s.setAutoCheck);
  const check = useUpdateStore((s) => s.check);
  const [draft, setDraft] = useState(repo);
  const [upToDate, setUpToDate] = useState(false);
  const [installed, setInstalled] = useState(APP_VERSION);

  useEffect(() => {
    void runtimeGetVersion(APP_VERSION).then(setInstalled);
  }, []);

  const save = () => setRepo(draft);

  const onCheck = async () => {
    setUpToDate(false);
    setRepo(draft);
    // setRepo is synchronous, so check() sees the new value.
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
        <label className="text-xs font-semibold">{t("updates.sourceLabel")}</label>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          placeholder="owner/repo"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="w-full rounded-lg border border-slate-300 dark:border-white/[0.1] bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#0B57D0]/40"
        />
        {draft && !isValidRepo(draft) && (
          <p className="text-[0.6875rem] text-amber-600">{t("updates.sourceFormat")}</p>
        )}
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
