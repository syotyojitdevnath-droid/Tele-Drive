import i18n from "i18next";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { OFFICIAL_UPDATE_REPO } from "@/lib/update/config";
import { APP_VERSION } from "@/lib/telegram/config";
import { runtimeGetVersion } from "@/lib/runtime/bridge";
import { compareVersions, fetchLatestRelease, isValidRepo, type ReleaseInfo } from "@/lib/update/updateChecker";

/** Turns the checker's error codes into a message in the current language. */
function describeError(err: unknown): string {
  const code = err instanceof Error ? err.message : "";
  if (code === "not_found") return i18n.t("settings:updates.errors.notFound");
  if (code === "no_tag") return i18n.t("settings:updates.errors.noTag");
  if (code.startsWith("server:")) return i18n.t("settings:updates.errors.server", { status: code.slice(7) });
  return i18n.t("settings:updates.errors.generic");
}

export type CheckResult = "update" | "latest" | "error" | "no-repo";

interface UpdateState {
  repo: string;
  autoCheck: boolean;
  lastCheckedAt: number | null;
  /** Version the user chose "Later" for; not shown again until a newer one appears. */
  dismissedVersion: string | null;
  available: ReleaseInfo | null;
  dialogOpen: boolean;
  checking: boolean;
  error: string | null;
  /** Ignored. The update repository is fixed to the official TeleDrive project. */
  setRepo: (repo: string) => void;
  setAutoCheck: (on: boolean) => void;
  dismiss: () => void;
  openDialog: () => void;
  /** `manual` checks always surface the result; automatic ones stay quiet unless something new exists. */
  check: (manual: boolean) => Promise<CheckResult>;
}

export const useUpdateStore = create<UpdateState>()(
  persist(
    (set, get) => ({
      repo: OFFICIAL_UPDATE_REPO,
      autoCheck: true,
      lastCheckedAt: null,
      dismissedVersion: null,
      available: null,
      dialogOpen: false,
      checking: false,
      error: null,
      setRepo: () => set({ repo: OFFICIAL_UPDATE_REPO, error: null }),
      setAutoCheck: (autoCheck) => set({ autoCheck }),
      dismiss: () => set((s) => ({ dialogOpen: false, dismissedVersion: s.available?.version ?? s.dismissedVersion })),
      openDialog: () => set({ dialogOpen: true }),
      check: async (manual) => {
        const repo = OFFICIAL_UPDATE_REPO;
        const { checking, dismissedVersion } = get();
        if (get().repo !== repo) set({ repo });
        if (checking) return "latest";
        if (!isValidRepo(repo)) {
          if (manual) set({ error: i18n.t("settings:updates.needRepo") });
          return "no-repo";
        }
        set({ checking: true, error: null, repo });
        try {
          const [release, installed] = await Promise.all([
            fetchLatestRelease(repo),
            runtimeGetVersion(APP_VERSION),
          ]);
          const isNewer = compareVersions(release.version, installed) > 0;
          set({
            checking: false,
            lastCheckedAt: Date.now(),
            available: isNewer || manual ? release : null,
            dialogOpen: manual || (isNewer && dismissedVersion !== release.version),
          });
          return isNewer ? "update" : "latest";
        } catch (err) {
          set({ checking: false, error: manual ? describeError(err) : null });
          return "error";
        }
      },
    }),
    {
      name: "app-update-storage",
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<UpdateState>),
        repo: OFFICIAL_UPDATE_REPO,
      }),
      partialize: (s) => ({
        repo: OFFICIAL_UPDATE_REPO,
        autoCheck: s.autoCheck,
        lastCheckedAt: s.lastCheckedAt,
        dismissedVersion: s.dismissedVersion,
      }),
    }
  )
);
