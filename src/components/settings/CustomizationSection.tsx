import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  BRAND_DEFAULTS,
  useBrandStore,
  type BrandKey,
  type SizeOption,
} from "@/stores/brandStore";

const card =
  "p-6 border border-slate-200/90 dark:border-white/[0.06] rounded-2xl bg-[color:var(--c-surface)] dark:bg-[color:var(--c-0C0D0F)] shadow-xs space-y-5";

type ColorKey = Extract<BrandKey, "primaryColor" | "bgLight" | "bgDark" | "textLight" | "textDark">;

function ColorField(props: { label: string; hint: string; field: ColorKey }) {
  const { t } = useTranslation("settings");
  const value = useBrandStore((s) => s[props.field]);
  const setField = useBrandStore((s) => s.setField);
  const resetField = useBrandStore((s) => s.resetField);
  const changed = value.toLowerCase() !== BRAND_DEFAULTS[props.field].toLowerCase();

  return (
    <div className="flex items-center gap-3 p-3 rounded-xl border border-slate-200/80 dark:border-white/[0.06]">
      <input
        type="color"
        value={value}
        onChange={(e) => setField(props.field, e.target.value.toUpperCase())}
        className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
        aria-label={props.label}
      />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold">{props.label}</div>
        <div className="text-[0.6875rem] opacity-60 truncate">{props.hint}</div>
      </div>
      <code className="text-[0.6875rem] font-mono opacity-70">{value.toUpperCase()}</code>
      {changed && (
        <button
          type="button"
          onClick={() => resetField(props.field)}
          title={t("customize.reset")}
          className="opacity-60 hover:opacity-100 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

const SIZE_IDS: SizeOption[] = ["small", "medium", "large"];

function SizePicker(props: { label: string; hint: string; field: "folderSize" | "fileSize" }) {
  const { t } = useTranslation("settings");
  const value = useBrandStore((s) => s[props.field]);
  const setField = useBrandStore((s) => s.setField);
  const resetField = useBrandStore((s) => s.resetField);
  const changed = value !== BRAND_DEFAULTS[props.field];
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold">{props.label}</div>
          <div className="text-[0.6875rem] opacity-60">{props.hint}</div>
        </div>
        {changed && (
          <button
            type="button"
            onClick={() => resetField(props.field)}
            title={t("customize.reset")}
            aria-label={t("customize.reset")}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="inline-flex rounded-full border border-slate-200 dark:border-white/[0.1] p-0.5">
        {SIZE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setField(props.field, id)}
            className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
              value === id
                ? "bg-[color:var(--c-0B57D0)] text-white"
                : "hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            }`}
          >
            {t(`customize.sizes.${id}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function CustomizationSection() {
  const { t } = useTranslation("settings");
  const textScale = useBrandStore((s) => s.textScale);
  const setField = useBrandStore((s) => s.setField);
  const resetField = useBrandStore((s) => s.resetField);
  const resetAll = useBrandStore((s) => s.resetAll);

  return (
    <div className="space-y-6 select-none">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">{t("customize.title")}</h2>
        <p className="text-sm opacity-70">
          {t("customize.description")}
        </p>
      </div>

      <div className={card}>
        <h3 className="text-sm font-semibold">{t("customize.text.title")}</h3>
        <div className="space-y-3">
          <div className="flex items-center gap-4">
            <span className="text-xs opacity-60">A</span>
            <input
              type="range"
              min={80}
              max={150}
              step={5}
              value={textScale}
              onChange={(e) => setField("textScale", Number(e.target.value))}
              className="flex-1 accent-[color:var(--c-0B57D0)] cursor-pointer"
              aria-label={t("customize.text.aria")}
            />
            <span className="text-xl opacity-60 leading-none">A</span>
            <span className="w-12 text-right text-xs font-mono">{textScale}%</span>
            {textScale !== BRAND_DEFAULTS.textScale && (
              <button
                type="button"
                onClick={() => resetField("textScale")}
                title={t("customize.reset")}
                aria-label={t("customize.reset")}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              ["small", 90],
              ["default", 100],
              ["large", 115],
              ["xlarge", 130],
            ].map(([label, v]) => (
              <button
                key={label as string}
                type="button"
                onClick={() => setField("textScale", v as number)}
                className={`px-3 py-1.5 rounded-full border text-xs cursor-pointer ${
                  textScale === v
                    ? "border-[color:var(--c-0B57D0)] text-[color:var(--c-0B57D0)] font-semibold"
                    : "border-slate-200 dark:border-white/[0.1]"
                }`}
              >
                {t(`customize.text.${label}`)}
              </button>
            ))}
          </div>
          <p className="text-sm opacity-80">
            {t("customize.text.preview")}
          </p>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-sm font-semibold">{t("customize.sizes.title")}</h3>
        <SizePicker label={t("customize.sizes.folderLabel")} hint={t("customize.sizes.folderHint")} field="folderSize" />
        <SizePicker label={t("customize.sizes.fileLabel")} hint={t("customize.sizes.fileHint")} field="fileSize" />
      </div>

      <div className={card}>
        <h3 className="text-sm font-semibold">{t("customize.colors.title")}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ColorField label={t("customize.colors.primary")} hint={t("customize.colors.primaryHint")} field="primaryColor" />
          <ColorField label={t("customize.colors.bgLight")} hint={t("customize.colors.bgLightHint")} field="bgLight" />
          <ColorField label={t("customize.colors.bgDark")} hint={t("customize.colors.bgDarkHint")} field="bgDark" />
          <ColorField label={t("customize.colors.textLight")} hint={t("customize.colors.textHint")} field="textLight" />
          <ColorField label={t("customize.colors.textDark")} hint={t("customize.colors.textHint")} field="textDark" />
        </div>
      </div>

      <Button variant="outline" size="sm" onClick={resetAll} className="rounded-full text-xs gap-2 cursor-pointer">
        <RotateCcw className="h-3.5 w-3.5" />
        {t("customize.resetAll")}
      </Button>
    </div>
  );
}
