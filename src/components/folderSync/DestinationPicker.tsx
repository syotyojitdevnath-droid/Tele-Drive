import { useMemo, useState } from "react";
import { ChevronRight, Folder, FolderPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { childPath, listDestinationFolders } from "@/lib/folderSync/destinationFolders";
import { normalizeDestination } from "@/lib/folderSync/presentation";
import { useFileStore } from "@/stores/fileStore";

interface DestinationPickerProps {
  /** The folder to start in. */
  initialPath: string;
  onChoose: (path: string) => void;
  onClose: () => void;
}

/** Walks through the TeleDrive folders to choose the one a phone folder syncs into, or names a new one. */
export default function DestinationPicker({ initialPath, onChoose, onClose }: DestinationPickerProps) {
  const { t } = useTranslation("folderSync");
  const files = useFileStore((s) => s.files);
  const [path, setPath] = useState(initialPath);
  const [newName, setNewName] = useState("");
  const [isInvalid, setIsInvalid] = useState(false);
  const folders = useMemo(() => listDestinationFolders(files, path), [files, path]);
  const crumbs = path.split("/").filter(Boolean);

  const open = (next: string) => {
    setPath(next);
    setNewName("");
    setIsInvalid(false);
  };

  const addFolder = () => {
    const name = newName.trim();
    const next = name.includes("/") ? null : normalizeDestination(childPath(path, name));
    if (!name || !next || next === path) {
      setIsInvalid(true);
      return;
    }
    open(next);
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-md gap-3">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-left">{t("picker.title")}</DialogTitle>
          <DialogDescription className="text-xs text-left">{t("picker.description")}</DialogDescription>
        </DialogHeader>

        <nav aria-label={t("picker.location")} className="flex flex-wrap items-center gap-0.5 text-xs">
          <button type="button" onClick={() => open("/")} className="rounded px-1.5 py-1 font-medium hover:bg-slate-100 dark:hover:bg-white/[0.08]">
            TeleDrive
          </button>
          {crumbs.map((name, index) => (
            <span key={`${index}-${name}`} className="flex min-w-0 items-center gap-0.5">
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <button
                type="button"
                onClick={() => open(`/${crumbs.slice(0, index + 1).join("/")}`)}
                className="max-w-40 truncate rounded px-1.5 py-1 font-medium hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                {name}
              </button>
            </span>
          ))}
        </nav>

        <div className="h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/[0.08]">
          {folders.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 dark:text-slate-400">{t("picker.empty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              {folders.map((folder) => (
                <li key={folder.path}>
                  <button
                    type="button"
                    onClick={() => open(folder.path)}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                  >
                    <Folder className="h-4 w-4 shrink-0 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)]" />
                    <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            addFolder();
          }}
        >
          <div className="flex gap-2">
            <input
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setIsInvalid(false);
              }}
              placeholder={t("picker.newFolder")}
              aria-label={t("picker.newFolder")}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-white/[0.12] bg-[color:var(--c-surface)] dark:bg-white/[0.04] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            <Button type="submit" variant="outline" className="shrink-0 gap-1.5 rounded-lg" disabled={!newName.trim()}>
              <FolderPlus className="h-4 w-4" />
              {t("picker.add")}
            </Button>
          </div>
          {isInvalid && (
            <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
              {t("form.destinationInvalid")}
            </p>
          )}
        </form>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="rounded-full" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button className="rounded-full" onClick={() => onChoose(path)}>
            {t("picker.use")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
