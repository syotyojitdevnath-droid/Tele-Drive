import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderSync, Plus } from "lucide-react";
import { defaultRuntime, useFolderSyncStore } from "@/lib/folderSync/store";
import { resumePair } from "@/lib/folderSync/pairActions";
import AddPairForm from "@/components/folderSync/AddPairForm";
import BackgroundSection from "@/components/folderSync/BackgroundSection";
import PairCard from "@/components/folderSync/PairCard";
import { hasAndroidBridge } from "@/lib/native/androidBridge";

/** The Folder Sync screen: the one-way explanation, the folder list and the add form. Used on the page and in Settings. */
export default function FolderSyncPanel() {
  const { t } = useTranslation("folderSync");
  const pairs = useFolderSyncStore((s) => s.pairs);
  const runtime = useFolderSyncStore((s) => s.runtime);
  const [adding, setAdding] = useState(false);

  // A folder can be left "Paused" while it is still switched on, after a sync was interrupted.
  // Turn it back on. A folder the user actually paused stays off.
  useEffect(() => {
    const state = useFolderSyncStore.getState();
    for (const pair of state.pairs) {
      if (pair.enabled && state.runtime[pair.id]?.status === "paused") resumePair(pair.id);
    }
  }, []);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.03] p-4 space-y-2">
        <p className="text-sm text-slate-700 dark:text-slate-300">{t("intro")}</p>
        {!hasAndroidBridge() && <p className="text-xs text-slate-500 dark:text-slate-400">{t("limits")}</p>}
      </section>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{t("pairsTitle")}</h2>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("addFolder")}
          </button>
        )}
      </div>

      {adding && <AddPairForm onDone={() => setAdding(false)} />}

      {pairs.length === 0 && !adding && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/[0.12] p-6 text-center space-y-2">
          <FolderSync className="mx-auto h-6 w-6 text-slate-400" />
          <p className="text-sm font-medium">{t("emptyTitle")}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t("emptyBody")}</p>
        </div>
      )}

      <ul className="space-y-3">
        {pairs.map((pair) => (
          <li key={pair.id}>
            <PairCard pair={pair} runtime={runtime[pair.id] ?? defaultRuntime()} />
          </li>
        ))}
      </ul>

      {hasAndroidBridge() && pairs.length > 0 && <BackgroundSection />}
    </div>
  );
}
