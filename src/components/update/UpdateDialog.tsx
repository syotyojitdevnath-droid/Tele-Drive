import { Download, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { runtimeGetVersion, runtimeOpenUrl } from "@/lib/runtime/bridge";
import { APP_VERSION } from "@/lib/telegram/config";
import { compareVersions } from "@/lib/update/updateChecker";
import { useUpdateStore } from "@/stores/updateStore";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Pop-up shown when a newer release is found. */
export default function UpdateDialog() {
  const { t } = useTranslation("settings");
  const open = useUpdateStore((s) => s.dialogOpen);
  const info = useUpdateStore((s) => s.available);
  const dismiss = useUpdateStore((s) => s.dismiss);
  const [installed, setInstalled] = useState(APP_VERSION);
  const alreadyLatest = compareVersions(info?.version ?? installed, installed) <= 0;

  useEffect(() => {
    void runtimeGetVersion(APP_VERSION).then(setInstalled);
  }, []);

  if (!info) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && dismiss()}>
      <DialogContent className="max-w-md p-6 rounded-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-full flex items-center justify-center bg-[color:var(--c-E8F0FE)] dark:bg-[color:var(--c-004A77)]/40">
              <Sparkles className="h-5 w-5 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-A8C7FA)]" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">{alreadyLatest ? t("updates.dialog.downloadLatest") : t("updates.dialog.title")}</DialogTitle>
              <DialogDescription className="text-xs">
                v{installed} → v{info.version}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {info.notes && (
          <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-white/[0.08] p-3 text-xs whitespace-pre-wrap leading-relaxed">
            {info.notes}
          </div>
        )}
        <DialogFooter className="mt-4 gap-2 sm:gap-2">
          <Button variant="outline" className="rounded-full" onClick={dismiss}>
            {t("updates.dialog.later")}
          </Button>
          <Button
            className="rounded-full gap-2"
            onClick={() => {
              void runtimeOpenUrl(info.apkUrl ?? info.pageUrl);
              dismiss();
            }}
          >
            <Download className="h-4 w-4" />
            {alreadyLatest ? t("updates.dialog.download") : t("updates.dialog.install")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
