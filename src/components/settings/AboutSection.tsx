import { useState, useEffect } from "react";
import { ShieldAlert } from "lucide-react";
import { APP_VERSION } from "@/lib/telegram/config";
import { runtimeGetVersion } from "@/lib/runtime/bridge";

const GITHUB_PROFILE = "https://github.com/syotyojitdevnath-droid";

function GithubMark(props: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={props.className} aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.7 7.7 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/**
 * About copy is fixed. Do not replace it with translated paraphrases.
 */
export default function AboutSection() {
  const [version, setVersion] = useState(APP_VERSION);

  useEffect(() => {
    void runtimeGetVersion(APP_VERSION).then(setVersion);
  }, []);

  return (
    <div className="space-y-6 select-none max-w-3xl">
      <div>
        <h3 className="text-xl font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          About TeleDrive
        </h3>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] mt-1">
          Explore the application, its features, update information, and open-source project.
        </p>
      </div>

      <div className="p-6 bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] border border-slate-200/90 dark:border-white/[0.06] rounded-2xl space-y-4">
        <div className="flex items-center gap-3.5">
          <img
            src="/teledrive.png"
            alt="TeleDrive"
            className="h-12 w-12 object-contain rounded-2xl shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h4 className="text-base font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
                TeleDrive
              </h4>
              <span className="inline-flex items-center font-mono text-xs px-2.5 py-0.5 rounded-full border border-slate-200/80 dark:border-white/[0.1]">
                v{version}
              </span>
            </div>
            <p className="text-xs text-[color:var(--c-747775)] mt-0.5">
              Telegram-Powered Virtual Cloud Storage
            </p>
          </div>
        </div>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] leading-relaxed">
          TeleDrive is an open-source, cross-platform cloud storage client powered by Telegram. It connects your file storage to a private Telegram channel and organizes your content into a virtual, hierarchical drive with fast search, media previews, and real-time synchronization.
        </p>
      </div>

      <div className="p-6 rounded-2xl border border-slate-200/90 dark:border-white/[0.06] bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[color:var(--c-747775)]">
          Created & Developed By
        </h4>
        <p className="text-lg font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          Syotyojit Dev Nath Ovi
        </p>
        <p className="text-sm font-medium text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)]">
          Main Developer & Project Creator
        </p>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] leading-relaxed pt-1">
          TeleDrive was developed with assistance from ChatGPT, Claude, and Grok. These tools provided development assistance throughout the development process. The main developer and project creator is Syotyojit Dev Nath Ovi.
        </p>
      </div>

      <a
        href={GITHUB_PROFILE}
        target="_blank"
        rel="noreferrer"
        className="flex items-start gap-3 p-6 rounded-2xl border border-slate-200/90 dark:border-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/[0.03]"
      >
        <GithubMark className="h-5 w-5 mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wide text-[color:var(--c-747775)]">
            Open Source Project
          </span>
          <span className="block text-base font-semibold mt-1">syotyojitdevnath-droid</span>
          <span className="block text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)] mt-1">
            Explore the source code, development progress, and project updates on GitHub.
          </span>
          <span className="block text-xs font-mono mt-2 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)] break-all">
            {GITHUB_PROFILE}
          </span>
        </span>
      </a>

      <div className="flex gap-3.5 p-4 rounded-2xl bg-slate-50 dark:bg-[color:var(--c-060709)] border border-slate-200/70 dark:border-white/[0.06]">
        <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)]" />
        <div className="space-y-1 text-xs leading-relaxed text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          <h5 className="font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
            Disclaimer
          </h5>
          <p>
            TeleDrive is an independent, open-source client application. It is not affiliated with, authorized, maintained, sponsored, or endorsed by Telegram FZ-LLC or any of its affiliates.
          </p>
        </div>
      </div>
    </div>
  );
}
