import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, FolderInput, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { androidBridge, hasAndroidBridge } from "@/lib/native/androidBridge";
import { normalizeFolderPath } from "@/lib/utils";
import { useDownloadMappings } from "@/lib/storage/downloadMappings";
import { useFileStore } from "@/stores/fileStore";

export default function DownloadsSection() {
  const { t } = useTranslation("settings");
  const mappings = useDownloadMappings((s) => s.mappings);
  const defaultDestLabel = useDownloadMappings((s) => s.defaultDestLabel);
  const addMapping = useDownloadMappings((s) => s.addMapping);
  const updateMapping = useDownloadMappings((s) => s.updateMapping);
  const removeMapping = useDownloadMappings((s) => s.removeMapping);
  const setDefaultDest = useDownloadMappings((s) => s.setDefaultDest);
  const files = useFileStore((s) => s.files);
  const [source, setSource] = useState("/");
  const [editingId, setEditingId] = useState<string | null>(null);

  const folders = useMemo(() => {
    const paths = new Set<string>(["/"]);
    for (const file of files) {
      paths.add(normalizeFolderPath(file.folderPath));
      if (file.mime === "inode/directory" || file.mime === "application/x-directory") {
        const parent = normalizeFolderPath(file.folderPath);
        paths.add(parent === "/" ? `/${file.name}` : `${parent}/${file.name}`);
      }
    }
    return [...paths].sort((a, b) => a.localeCompare(b));
  }, [files]);

  const pick = async (): Promise<{ uri: string; label: string } | null> => {
    if (!hasAndroidBridge()) {
      toast.info(t("downloads.androidOnly", "Choose the phone folder in the Android app. Other platforms keep the save dialog."));
      return null;
    }
    const picked = await androidBridge.pickFolder();
    if (!picked?.uri) return null;
    return { uri: picked.uri, label: picked.name || picked.uri };
  };

  const add = async () => {
    const dest = await pick();
    if (!dest) return;
    const path = normalizeFolderPath(source);
    if (editingId) {
      updateMapping(editingId, { sourcePath: path, destUri: dest.uri, destLabel: dest.label });
      setEditingId(null);
    } else {
      addMapping({ sourcePath: path, destUri: dest.uri, destLabel: dest.label });
    }
    toast.success(t("downloads.saved", "Download folder saved."));
  };

  return (
    <div className="space-y-6 select-none max-w-3xl">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight flex items-center gap-2">
          <Download className="h-5 w-5" />
          {t("downloads.title", "Downloads")}
        </h2>
        <p className="text-sm opacity-70">
          {t(
            "downloads.description",
            "Send each TeleDrive folder to a folder on this phone. A file with the same name is saved as “name (2).ext” instead of replacing the existing file.",
          )}
        </p>
      </div>

      <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-white/[0.06] space-y-3">
        <div className="text-sm font-semibold">{t("downloads.newMapping", "Folder mapping")}</div>
        <label className="block text-xs font-medium opacity-70">
          {t("downloads.source", "TeleDrive folder")}
          <input
            list="teledrive-download-folders"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-transparent px-3 py-2 text-sm"
          />
          <datalist id="teledrive-download-folders">
            {folders.map((folder) => (
              <option key={folder} value={folder} />
            ))}
          </datalist>
        </label>
        <Button type="button" onClick={() => void add()} className="rounded-full gap-2 text-xs">
          <FolderInput className="h-3.5 w-3.5" />
          {editingId
            ? t("downloads.update", "Choose phone folder and update")
            : t("downloads.add", "Choose phone folder and add")}
        </Button>
      </div>

      <div className="space-y-2">
        {mappings.length === 0 && (
          <p className="text-sm opacity-60">{t("downloads.empty", "No folder mappings yet.")}</p>
        )}
        {mappings.map((item) => (
          <div key={item.id} className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-white/[0.06] p-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{item.sourcePath}</div>
              <div className="text-xs opacity-60 truncate">{item.destLabel}</div>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full text-xs"
                onClick={() => {
                  setEditingId(item.id);
                  setSource(item.sourcePath);
                }}
              >
                {t("downloads.edit", "Edit")}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t("downloads.remove", "Remove")}
                onClick={() => {
                  removeMapping(item.id);
                  if (editingId === item.id) setEditingId(null);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-white/[0.06] space-y-3">
        <div className="text-sm font-semibold">{t("downloads.defaultTitle", "Default download location")}</div>
        <p className="text-xs opacity-60">
          {defaultDestLabel
            ? t("downloads.defaultCurrent", "Files without a mapping go to {{name}}.", { name: defaultDestLabel })
            : t("downloads.defaultNone", "Files without a mapping ask where to save.")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-full text-xs"
            onClick={() => {
              void (async () => {
                const dest = await pick();
                if (!dest) return;
                setDefaultDest(dest);
              })();
            }}
          >
            {t("downloads.chooseDefault", "Choose default folder")}
          </Button>
          {defaultDestLabel && (
            <Button type="button" variant="ghost" className="rounded-full text-xs" onClick={() => setDefaultDest(null)}>
              {t("downloads.clearDefault", "Use the save dialog")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
