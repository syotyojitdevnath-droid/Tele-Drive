import { Link } from "react-router-dom";
import { FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import FolderSyncPanel from "@/components/folderSync/FolderSyncPanel";
import { FOLDER_SYNC_SCROLL_CLASS } from "@/lib/files/browserLayout";

export default function FolderSyncPage() {
  const { t } = useTranslation("folderSync");
  return (
    <div className={FOLDER_SYNC_SCROLL_CLASS}>
      <div className="mx-auto w-full max-w-3xl px-4 py-5 pb-28 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">{t("subtitle")}</p>
          </div>
          <Link
            to="/drive/backups"
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-slate-300 dark:border-white/[0.1] px-3.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {t("viewBackups")}
          </Link>
        </div>
        <FolderSyncPanel />
      </div>
    </div>
  );
}
