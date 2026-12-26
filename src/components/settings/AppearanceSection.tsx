import { Sun, Moon, Laptop, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUIStore } from "@/stores/uiStore";
import { cn } from "@/lib/utils";

export default function AppearanceSection() {
  const { t } = useTranslation("settings");
  const theme = useUIStore((state) => state.theme);
  const setTheme = useUIStore((state) => state.setTheme);

  const themeOptions = [
    {
      label: t("appearance.themes.light.label"),
      value: "light" as const,
      icon: Sun,
      description: t("appearance.themes.light.description"),
      frame: "bg-[#F8FAFD]",
      sidebar: "bg-white",
      bar: "bg-[#0B57D0]",
      chip: "bg-[#D3E3FD]",
      tile: "bg-white",
    },
    {
      label: t("appearance.themes.dark.label"),
      value: "dark" as const,
      icon: Moon,
      description: t("appearance.themes.dark.description"),
      frame: "bg-[#0E0F11]",
      sidebar: "bg-[#16181C]",
      bar: "bg-[#8AB4F8]",
      chip: "bg-[#1F2937]",
      tile: "bg-[#1A1C20]",
    },
    {
      label: t("appearance.themes.system.label"),
      value: "system" as const,
      icon: Laptop,
      description: t("appearance.themes.system.description"),
      frame: "bg-gradient-to-r from-[#F8FAFD] to-[#0E0F11]",
      sidebar: "bg-gradient-to-r from-white to-[#16181C]",
      bar: "bg-[#0B57D0]",
      chip: "bg-gradient-to-r from-[#D3E3FD] to-[#1F2937]",
      tile: "bg-gradient-to-r from-white to-[#1A1C20]",
    },
  ];
  const selected = themeOptions.find((opt) => opt.value === theme) ?? themeOptions[2];

  return (
    <div className="space-y-5 select-none">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">
          {t("appearance.title")}
        </h2>
        <p className="text-sm text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]">
          {t("appearance.themeMode.description")}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[color:var(--c-F0F4F9)] p-1 dark:bg-[#101114]">
        {themeOptions.map((opt) => {
          const Icon = opt.icon;
          const isSelected = theme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTheme(opt.value)}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold",
                isSelected
                  ? "bg-[color:var(--c-surface)] text-[color:var(--c-0B57D0)] shadow-sm dark:bg-[#1C1E22] dark:text-[color:var(--c-A8C7FA)]"
                  : "text-[color:var(--c-444746)] dark:text-[color:var(--c-C4C7C5)]"
              )}
            >
              <Icon className="h-4 w-4" />
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className={cn("overflow-hidden rounded-3xl border border-slate-200 p-3 dark:border-white/[0.08]", selected.frame)}>
        <div className="flex h-44 gap-2">
          <div className={cn("flex w-[30%] flex-col gap-2 rounded-2xl p-2.5", selected.sidebar)}>
            <div className={cn("h-2 w-10 rounded-full", selected.bar)} />
            <div className={cn("h-7 rounded-lg", selected.chip)} />
            <div className={cn("h-7 rounded-lg opacity-70", selected.chip)} />
            <div className={cn("h-7 rounded-lg opacity-40", selected.chip)} />
          </div>
          <div className="flex flex-1 flex-col gap-2">
            <div className={cn("h-8 rounded-xl", selected.tile)} />
            <div className="grid flex-1 grid-cols-2 gap-2">
              <div className={cn("rounded-2xl", selected.tile)} />
              <div className={cn("rounded-2xl", selected.tile)} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-[color:var(--c-surface)] px-4 py-3 dark:border-white/[0.06] dark:bg-[#101114]">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--c-0B57D0)] text-white dark:bg-[color:var(--c-A8C7FA)] dark:text-[#062E6F]">
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
        <div>
          <p className="text-sm font-semibold text-[color:var(--c-1F1F1F)] dark:text-[color:var(--c-E3E3E3)]">{selected.label}</p>
          <p className="text-xs leading-relaxed text-[color:var(--c-747775)] dark:text-[color:var(--c-8E918F)]">{selected.description}</p>
        </div>
      </div>
    </div>
  );
}
