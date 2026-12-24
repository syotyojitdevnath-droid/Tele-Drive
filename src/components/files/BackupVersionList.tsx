import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, History } from "lucide-react";
import { logger } from "@/lib/logger";
import { findBackupVersions, type ManifestVersion } from "@/lib/backup/manifest";
import { findSyncedVersions } from "@/lib/folderSync/versions";
import { isWebRuntime } from "@/lib/runtime/bridge";
import type { TeleFile } from "@/lib/types";

interface BackupVersionListProps {
  file: TeleFile;
  formatBytes: (bytes: number) => string;
  formatDateTime: (ts: number) => string;
}

/** "report.pdf" + date → "report (2026-11-20 14-05).pdf" */
export function versionFileName(name: string, uploadedAt: string): string {
  const d = new Date(uploadedAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = Number.isFinite(d.getTime())
    ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}`
    : "old";
  const dot = name.lastIndexOf(".");
  return dot > 0
    ? `${name.slice(0, dot)} (${stamp})${name.slice(dot)}`
    : `${name} (${stamp})`;
}

/**
 * Earlier versions the device backup or Folder Sync kept for this file. Each one downloads
 * through the normal download flow under a dated name, so restoring never
 * overwrites the current copy.
 */
export function BackupVersionList({ file, formatBytes, formatDateTime }: BackupVersionListProps) {
  const { t } = useTranslation("files");
  const [versions, setVersions] = useState<ManifestVersion[] | null>(null);
  const isSynced = Boolean(file.replacedMessageIds?.length);

  useEffect(() => {
    let cancelled = false;
    setVersions(null);
    if (isWebRuntime() || !file.channelId || !(Number(file.messageId) > 0)) {
      setVersions([]);
      return;
    }
    const find = isSynced ? findSyncedVersions : findBackupVersions;
    find(file.channelId, Number(file.messageId))
      .then((found) => { if (!cancelled) setVersions(found); })
      .catch((err) => {
        logger.warn("[BackupVersionList] could not load versions:", err);
        if (!cancelled) setVersions([]);
      });
    return () => { cancelled = true; };
  }, [file.channelId, file.messageId, isSynced]);

  // Only the phone that syncs a file knows the details of its earlier versions.
  if (!versions || (isSynced && versions.length === 0)) return null;

  function download(version: ManifestVersion) {
    // Built field by field: segments/encryption of the current copy do not
    // describe an older upload.
    const detail: TeleFile = {
      id: `backup_version_${version.messageId}`,
      name: versionFileName(file.name, version.uploadedAt),
      size: version.size,
      mime: file.mime,
      folderPath: file.folderPath,
      messageId: version.messageId,
      channelId: file.channelId,
      uploadedAt: Date.parse(version.uploadedAt) || file.uploadedAt,
      ...(version.hash ? { hash: version.hash } : {}),
      ...(version.segments ? { segments: version.segments } : {}),
      starred: false,
      trashed: false,
    };
    window.dispatchEvent(new CustomEvent("teledrive-download-file", { detail }));
  }

  return (
    <div className="space-y-2 pt-1">
      <span className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
        <History className="h-3.5 w-3.5" />
        {t("info.versions.title", "Previous versions")}
      </span>
      {versions.length === 0 ? (
        <p className="text-xs text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">
          {t("info.versions.none", "No earlier versions kept for this file.")}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] rounded-xl border border-slate-200/70 dark:border-white/[0.06] bg-[color:var(--c-F8FAFD)] dark:bg-[color:var(--c-0C0D0F)] text-xs">
          {versions.map((version) => (
            <li key={version.messageId} className="flex items-center justify-between gap-3 px-3.5 py-2">
              <span className="text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
                {formatDateTime(Date.parse(version.uploadedAt))}
                <span className="ml-2 text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">{formatBytes(version.size)}</span>
              </span>
              <button
                type="button"
                onClick={() => download(version)}
                aria-label={`${t("info.versions.download", "Download")} ${versionFileName(file.name, version.uploadedAt)}`}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium cursor-pointer text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)] hover:bg-[color:var(--c-E8F0FE)] dark:hover:bg-[color:var(--c-1F2124)]"
              >
                <Download className="h-3.5 w-3.5" />
                {t("info.versions.download", "Download")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
