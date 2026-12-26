import { useState, useEffect } from "react";
import { ArrowUpRight, Code2, ShieldCheck, Sparkles } from "lucide-react";
import { APP_VERSION } from "@/lib/telegram/config";
import { runtimeGetVersion } from "@/lib/runtime/bridge";

const GITHUB_PROFILE = "https://github.com/syotyojitdevnath-droid";
const GITHUB_REPOSITORY = "https://github.com/syotyojitdevnath-droid/Tele-Drive";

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
    <div className="mx-auto w-full max-w-3xl space-y-6 select-none pb-2">
      <div className="space-y-1">
        <h3 className="text-xl font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          About TeleDrive
        </h3>
        <p className="text-sm leading-relaxed text-[color:var(--c-747775)]">
          A little more about the app, the people behind it, and the project.
        </p>
      </div>

      <section className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-[color:var(--c-surface)] dark:border-white/[0.08] dark:bg-[color:var(--c-0C0D0F)]">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[color:var(--c-0B57D0)]/[0.07] blur-3xl dark:bg-[color:var(--c-8AB4F8)]/[0.09]" />
        <div className="relative space-y-5 p-6 sm:p-7">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[1.35rem] border border-slate-200/80 bg-white shadow-sm dark:border-white/[0.08] dark:bg-white/[0.04]">
              <img src="/teledrive.png" alt="TeleDrive" className="h-12 w-12 object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-xl font-bold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
                  TeleDrive
                </h4>
                <span className="rounded-full border border-slate-200/80 bg-white/70 px-2.5 py-1 font-mono text-[11px] font-medium text-[color:var(--c-444746)] dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-[color:var(--c-C4C7C5)]">
                  v{version}
                </span>
              </div>
              <p className="mt-1 text-sm text-[color:var(--c-747775)]">
                Your files. Your Telegram. Your drive.
              </p>
            </div>
          </div>

          <p className="max-w-2xl text-sm leading-7 text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
            TeleDrive is a cross-platform cloud storage client powered by Telegram. It turns a private Telegram channel into an organised virtual drive, with folders, search, file previews, and sync across your devices.
          </p>

          <div className="flex flex-wrap gap-2">
            {["Android", "Windows", "Linux", "macOS"].map((platform) => (
              <span key={platform} className="rounded-full border border-slate-200/80 px-3 py-1.5 text-xs font-medium text-[color:var(--c-444746)] dark:border-white/[0.1] dark:text-[color:var(--c-C4C7C5)]">
                {platform}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Open-source project
            </span>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200/90 bg-[color:var(--c-surface)] p-6 dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)] sm:p-7">
        <div className="flex items-center gap-2 text-[color:var(--c-747775)]">
          <Sparkles className="h-4 w-4" />
          <h4 className="text-xs font-semibold uppercase tracking-[0.14em]">The person behind TeleDrive</h4>
        </div>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[color:var(--c-0B57D0)]/[0.09] text-lg font-bold text-[color:var(--c-0B57D0)] dark:bg-[color:var(--c-8AB4F8)]/[0.12] dark:text-[color:var(--c-8AB4F8)]">
            SO
          </div>
          <div className="min-w-0">
            <p className="text-lg font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
              Syotyojit Dev Nath Ovi
            </p>
            <p className="mt-1 text-sm font-medium text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)]">
              Creator & Main Developer
            </p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-7 text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          TeleDrive is an independently developed project created and maintained by Syotyojit Dev Nath Ovi. AI tools including ChatGPT, Claude, and Grok were used as development assistants during the process. Product direction, project decisions, and development ownership remain with the project creator.
        </p>
      </section>

      <a
        href={GITHUB_REPOSITORY}
        target="_blank"
        rel="noreferrer"
        className="group flex items-center gap-4 rounded-3xl border border-slate-200/90 bg-[color:var(--c-surface)] p-5 transition-colors hover:border-[color:var(--c-0B57D0)]/30 hover:bg-slate-50 dark:border-white/[0.06] dark:bg-[color:var(--c-0C0D0F)] dark:hover:bg-white/[0.035] sm:p-6"
      >
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-[color:var(--c-1F1F1F)] dark:bg-white/[0.07] dark:text-[color:var(--c-E3E3E3)]">
          <GithubMark className="h-6 w-6" />
        </div>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold uppercase tracking-[0.13em] text-[color:var(--c-747775)]">
            Explore the project
          </span>
          <span className="mt-1 block text-base font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
            TeleDrive on GitHub
          </span>
          <span className="mt-1 block break-all text-xs text-[color:var(--c-747775)]">
            {GITHUB_PROFILE}
          </span>
        </span>
        <ArrowUpRight className="h-5 w-5 shrink-0 text-[color:var(--c-747775)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </a>

      <section className="rounded-3xl border border-slate-200/80 bg-slate-50/80 p-5 dark:border-white/[0.06] dark:bg-[color:var(--c-060709)] sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[color:var(--c-0B57D0)] dark:text-[color:var(--c-8AB4F8)]" />
          <h4 className="text-xs font-semibold uppercase tracking-[0.13em] text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
            Independent project
          </h4>
        </div>
        <p className="mt-2 text-xs leading-6 text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          TeleDrive is an independent client application. It is not affiliated with, authorized, maintained, sponsored, or endorsed by Telegram FZ-LLC or any of its affiliates. Telegram is a trademark of its respective owner.
        </p>
      </section>

      <div className="flex items-center justify-center gap-2 pb-1 text-[11px] text-[color:var(--c-747775)]">
        <Code2 className="h-3.5 w-3.5" />
        <span>Made with care by Syotyojit Dev Nath Ovi</span>
      </div>
    </div>
  );
}
