import { useEffect, useState } from "react";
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

const PALETTES: { id: string; colors: string[] }[] = [
  { id: "basic", colors: ["#000000", "#FFFFFF", "#E53935", "#FB8C00", "#FDD835", "#43A047", "#0B57D0", "#8E24AA"] },
  { id: "vibrant", colors: ["#FF1744", "#FF6D00", "#FFD600", "#00C853", "#00B0FF", "#651FFF", "#F50057", "#1DE9B6"] },
  { id: "pastel", colors: ["#FFCDD2", "#FFE0B2", "#FFF9C4", "#C8E6C9", "#BBDEFB", "#E1BEE7", "#F8BBD0", "#B2DFDB"] },
  { id: "warm", colors: ["#BF360C", "#E65100", "#EF6C00", "#F57C00", "#FF8A65", "#D84315", "#8D6E63", "#6D4C41"] },
  { id: "cool", colors: ["#01579B", "#0277BD", "#00838F", "#00695C", "#1565C0", "#283593", "#4527A0", "#00897B"] },
  { id: "neutral", colors: ["#212121", "#424242", "#616161", "#757575", "#9E9E9E", "#BDBDBD", "#E0E0E0", "#F5F5F5"] },
  { id: "dark", colors: ["#0B0C0E", "#16181D", "#1C1F26", "#12141A", "#0D1B2A", "#1B263B", "#1A1030", "#102027"] },
  { id: "light", colors: ["#FFFFFF", "#F8FAFD", "#F0F4F9", "#E8F0FE", "#E3F2FD", "#F3E5F5", "#FFF8E1", "#E8F5E9"] },
];

function normalizeHex(value: string): string | null {
  const raw = value.trim().replace(/^#/, "");
  if (/^[0-9A-Fa-f]{3}$/.test(raw)) {
    return `#${raw.split("").map((c) => c + c).join("").toUpperCase()}`;
  }
  if (/^[0-9A-Fa-f]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  return null;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ColorField(props: { label: string; hint: string; field: ColorKey }) {
  const { t } = useTranslation("settings");
  const value = useBrandStore((s) => s[props.field]);
  const setField = useBrandStore((s) => s.setField);
  const resetField = useBrandStore((s) => s.resetField);
  const [draft, setDraft] = useState(value);
  const [hex, setHex] = useState(value);
  const changed = value.toLowerCase() !== BRAND_DEFAULTS[props.field].toLowerCase();
  const dirty = draft.toLowerCase() !== value.toLowerCase();
  const parsed = normalizeHex(hex);
  const light = luminance(normalizeHex(draft) ?? "#000000");
  const poor =
    (props.field === "textLight" && light > 0.55) ||
    (props.field === "textDark" && light < 0.35) ||
    (props.field === "primaryColor" && light > 0.85);

  useEffect(() => {
    setDraft(value);
    setHex(value.toUpperCase());
  }, [value]);

  const choose = (next: string) => {
    const color = normalizeHex(next);
    if (!color) return;
    setDraft(color);
    setHex(color);
  };

  return (
    <div className="p-3 rounded-xl border border-slate-200/80 dark:border-white/[0.06] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold">{props.label}</div>
          <div className="text-[0.6875rem] opacity-60">{props.hint}</div>
        </div>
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

      <div
        className="h-14 rounded-xl border border-black/10 flex items-center justify-between px-3"
        style={{ background: draft, color: light > 0.6 ? "#111111" : "#FFFFFF" }}
      >
        <span className="text-xs font-semibold">{t("customize.colors.preview", "Preview")}</span>
        <span className="font-mono text-[0.6875rem]">{draft}</span>
      </div>

      {PALETTES.map((group) => (
        <div key={group.id} className="space-y-1">
          <div className="text-[0.625rem] uppercase tracking-wide opacity-50">
            {t(`customize.colors.palettes.${group.id}`, group.id)}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {group.colors.map((color) => {
              const selected = draft.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  onClick={() => choose(color)}
                  className={`h-6 w-6 rounded-full border cursor-pointer ${selected ? "ring-2 ring-offset-1 ring-[color:var(--c-0B57D0)]" : "border-black/10"}`}
                  style={{ background: color }}
                />
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex items-center gap-2">
        <input
          type="color"
          value={normalizeHex(draft) ?? "#000000"}
          onChange={(e) => choose(e.target.value)}
          className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
          aria-label={props.label}
        />
        <input
          value={hex}
          onChange={(e) => {
            setHex(e.target.value.toUpperCase());
            const next = normalizeHex(e.target.value);
            if (next) setDraft(next);
          }}
          spellCheck={false}
          className="flex-1 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-transparent px-2 py-1.5 font-mono text-xs"
          aria-label={`${props.label} hex`}
        />
      </div>
      {poor && (
        <p className="text-[0.6875rem] text-amber-600">
          {t("customize.colors.contrast", "This color may be hard to read. Check it in both light and dark mode.")}
        </p>
      )}
      {!parsed && (
        <p className="text-[0.6875rem] text-red-500">
          {t("customize.colors.hexInvalid", "Enter a hex color such as #0B57D0.")}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-full text-xs"
          disabled={!dirty || !parsed}
          onClick={() => parsed && setField(props.field, parsed)}
        >
          {t("customize.colors.apply", "Apply")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full text-xs"
          disabled={!dirty}
          onClick={() => choose(value)}
        >
          {t("customize.colors.cancel", "Cancel")}
        </Button>
      </div>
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
        <p className="text-sm opacity-70">{t("customize.description")}</p>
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
          <p className="text-sm opacity-80">{t("customize.text.preview")}</p>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-sm font-semibold">{t("customize.sizes.title")}</h3>
        <SizePicker label={t("customize.sizes.folderLabel")} hint={t("customize.sizes.folderHint")} field="folderSize" />
        <SizePicker label={t("customize.sizes.fileLabel")} hint={t("customize.sizes.fileHint")} field="fileSize" />
      </div>

      <div className={card}>
        <h3 className="text-sm font-semibold">{t("customize.colors.title")}</h3>
        <p className="text-xs opacity-60">
          {t("customize.colors.draftHint", "Choose a color, check the preview, then apply it. Cancel leaves the current color unchanged.")}
        </p>
        <div className="grid grid-cols-1 gap-3">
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
