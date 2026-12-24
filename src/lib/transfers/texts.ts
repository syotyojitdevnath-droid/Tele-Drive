import type { SessionTexts } from "@/lib/transfers/transferSession";

/** Translates a key of the "drive" texts. */
type Translate = (key: string, options?: Record<string, unknown>) => string;

function formatSpeed(bytesPerSecond: number): string {
  if (bytesPerSecond < 1024 * 1024) return `${Math.max(1, Math.round(bytesPerSecond / 1024))} KB`;
  return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MB`;
}

/** Texts for the Android notification. They contain counts and speeds, never names. */
export function sessionTexts(t: Translate): SessionTexts {
  return {
    title: (s) =>
      s.source === "folder-sync"
        ? t("transfers.native.syncing", { count: s.left })
        : t("transfers.native.uploading", { count: s.left }),
    text: (s) => {
      if (s.waitingFor === "network") return t("transfers.native.waitingNetwork");
      if (s.waitingFor === "retry") return t("transfers.native.waitingRetry");
      if (s.percent === null) return t("transfers.native.starting");
      if (s.slowed) return t("transfers.native.slowed", { percent: s.percent });
      return s.speed > 0
        ? t("transfers.native.progressSpeed", { percent: s.percent, speed: formatSpeed(s.speed) })
        : t("transfers.native.progress", { percent: s.percent });
    },
    result: (done, failed) => {
      if (failed > 0) {
        return { title: t("transfers.native.failedTitle", { count: failed }), text: t("transfers.native.failedText") };
      }
      if (done > 0) {
        return { title: t("transfers.native.doneTitle", { count: done }), text: t("transfers.native.doneText") };
      }
      return null;
    },
  };
}
