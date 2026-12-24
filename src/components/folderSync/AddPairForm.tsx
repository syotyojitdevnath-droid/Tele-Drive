import { useEffect, useRef, useState } from "react";
import { ArrowDown, Folder, Smartphone } from "lucide-react";
import { useTranslation } from "react-i18next";
import DestinationPicker from "@/components/folderSync/DestinationPicker";
import { isFilesystemPath } from "@/lib/folderSync/localTree";
import { createPair, pickSourceFolder, releaseSourceFolder, type PickedSource } from "@/lib/folderSync/pairActions";
import { folderName, suggestDestination } from "@/lib/folderSync/presentation";
import { logger } from "@/lib/logger";
import { hasAndroidBridge } from "@/lib/native/androidBridge";

const BOX =
  "flex min-w-0 items-center gap-2.5 rounded-lg border border-slate-300 dark:border-white/[0.12] bg-[color:var(--c-surface)] dark:bg-white/[0.04] px-3 py-2 text-sm";
const SIDE_BUTTON =
  "shrink-0 rounded-lg border border-slate-300 dark:border-white/[0.12] px-3 py-2 text-xs font-medium disabled:opacity-40";

/** Adds one phone folder → TeleDrive folder mapping and starts its first sync. */
export default function AddPairForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation("folderSync");
  const isAndroid = hasAndroidBridge();
  const [source, setSource] = useState<PickedSource | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [isChoosingDestination, setIsChoosingDestination] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const target = destination ?? (source ? suggestDestination(source.label) : "/Phone");

  // A folder that was picked but not added must not stay readable for TeleDrive.
  const unusedRef = useRef<string | null>(null);
  const release = (uri: string | null) => {
    if (uri) void releaseSourceFolder(uri).catch((err) => logger.debug("[folderSync] could not release a folder:", err));
  };
  useEffect(() => () => release(unusedRef.current), []);

  const chooseSource = async () => {
    setError(null);
    try {
      const picked = await pickSourceFolder(source?.uri);
      if (!picked) return;
      if (unusedRef.current && unusedRef.current !== picked.uri) release(unusedRef.current);
      unusedRef.current = picked.uri;
      setSource(picked);
    } catch (err) {
      logger.warn("[folderSync] folder picker failed:", err);
      setError(t(isAndroid ? "form.pickerFailed" : "form.pickerUnavailable"));
    }
  };

  const submit = async () => {
    if (!source) return;
    if (!isAndroid && !isFilesystemPath(source.uri)) {
      setError(t("form.localInvalid"));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await createPair(source, target);
      if (!result.ok) {
        setError(t(`form.reason.${result.reason}`));
        return;
      }
      unusedRef.current = null;
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.03] p-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="text-sm font-semibold">{t("form.title")}</h3>

      <div className="space-y-1">
        <span className="block text-xs font-medium">{t(isAndroid ? "form.localFolder" : "form.localFolderPath")}</span>
        <div className="flex gap-2">
          {isAndroid ? (
            <button type="button" onClick={() => void chooseSource()} className={`${BOX} flex-1 text-left`}>
              <Smartphone className="h-4 w-4 shrink-0 text-slate-500" />
              <span className={source ? "truncate" : "truncate text-slate-500 dark:text-slate-400"}>
                {source?.label ?? t("form.notChosen")}
              </span>
            </button>
          ) : (
            <input
              value={source?.uri ?? ""}
              onChange={(e) => {
                const uri = e.target.value;
                setSource(uri ? { uri, label: folderName(uri.trim()) || uri.trim() } : null);
              }}
              placeholder={t("form.localHint")}
              aria-label={t("form.localFolderPath")}
              className={`${BOX} flex-1 outline-none focus:ring-2 focus:ring-blue-500/40`}
              autoComplete="off"
            />
          )}
          <button type="button" onClick={() => void chooseSource()} className={SIDE_BUTTON}>
            {t("form.browse")}
          </button>
        </div>
        {isAndroid && <p className="text-[0.7rem] text-slate-500 dark:text-slate-400">{t("form.localRules")}</p>}
      </div>

      <div className="flex items-center gap-2 text-[0.7rem] text-slate-500 dark:text-slate-400">
        <ArrowDown className="h-4 w-4 shrink-0" />
        {t("form.oneWay")}
      </div>

      <div className="space-y-1">
        <span className="block text-xs font-medium">{t("form.destination")}</span>
        <div className="flex gap-2">
          <div className={`${BOX} flex-1`}>
            <Folder className="h-4 w-4 shrink-0 text-slate-500" />
            <span className="truncate">{target}</span>
          </div>
          <button type="button" onClick={() => setIsChoosingDestination(true)} className={SIDE_BUTTON}>
            {t("form.change")}
          </button>
        </div>
        <p className="text-[0.7rem] text-slate-500 dark:text-slate-400">{t("form.destinationHint")}</p>
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          {t("form.cancel")}
        </button>
        <button
          type="submit"
          disabled={busy || !source?.uri.trim()}
          className="rounded-full bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-40"
        >
          {t("form.create")}
        </button>
      </div>

      {isChoosingDestination && (
        <DestinationPicker
          initialPath={destination ?? "/"}
          onClose={() => setIsChoosingDestination(false)}
          onChoose={(path) => {
            setDestination(path);
            setIsChoosingDestination(false);
          }}
        />
      )}
    </form>
  );
}
