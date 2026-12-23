import { create, type StoreApi, type UseBoundStore } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

export type SizeOption = "small" | "medium" | "large";

export const SIZE_OPTIONS: readonly SizeOption[] = ["small", "medium", "large"];

/** Minimum card width (px) of the folder / file grids for each size option. */
export const FOLDER_MIN_PX: Record<SizeOption, number> = { small: 140, medium: 220, large: 320 };
export const FILE_MIN_PX: Record<SizeOption, number> = { small: 140, medium: 210, large: 300 };
/** Number of grid columns on phones for each size option. */
export const GRID_COLS_MOBILE: Record<SizeOption, number> = { small: 3, medium: 2, large: 1 };

/** Text size slider bounds (percent of the browser default). */
export const TEXT_SCALE_MIN = 80;
export const TEXT_SCALE_MAX = 150;
export const TEXT_SCALE_STEP = 5;

/** Original look & feel. Values equal to these produce no CSS overrides. */
export const BRAND_DEFAULTS = {
  primaryColor: "#0B57D0",
  bgLight: "#F8FAFD",
  bgDark: "#000000",
  textLight: "#1F1F1F",
  textDark: "#E3E3E3",
  /** App-wide text size in percent (100 = default). */
  textScale: 100,
  folderSize: "medium" as SizeOption,
  fileSize: "medium" as SizeOption,
};

export type BrandFields = typeof BRAND_DEFAULTS;
export type BrandKey = keyof BrandFields;

/** localStorage key and schema version. Version 2 is the layout used since 0.1.x. */
export const BRAND_STORAGE_KEY = "app-branding-storage";
export const BRAND_STORAGE_VERSION = 2;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function normalizeHex(value: unknown, fallback: string): string {
  return typeof value === "string" && HEX_COLOR.test(value.trim())
    ? value.trim().toUpperCase()
    : fallback;
}

function normalizeSize(value: unknown, fallback: SizeOption): SizeOption {
  return SIZE_OPTIONS.includes(value as SizeOption) ? (value as SizeOption) : fallback;
}

/** Accepts numbers or numeric strings, rounds to the slider step and clamps to the range. */
export function normalizeTextScale(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const stepped = Math.round(n / TEXT_SCALE_STEP) * TEXT_SCALE_STEP;
  return Math.min(TEXT_SCALE_MAX, Math.max(TEXT_SCALE_MIN, stepped));
}

/**
 * Turns any stored or incoming value into a safe BrandFields object. Invalid entries fall back
 * to the defaults, so corrupted localStorage data can never inject CSS.
 */
export function sanitizeBrandFields(input: unknown): BrandFields {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    primaryColor: normalizeHex(src.primaryColor, BRAND_DEFAULTS.primaryColor),
    bgLight: normalizeHex(src.bgLight, BRAND_DEFAULTS.bgLight),
    bgDark: normalizeHex(src.bgDark, BRAND_DEFAULTS.bgDark),
    textLight: normalizeHex(src.textLight, BRAND_DEFAULTS.textLight),
    textDark: normalizeHex(src.textDark, BRAND_DEFAULTS.textDark),
    textScale: normalizeTextScale(src.textScale, BRAND_DEFAULTS.textScale),
    folderSize: normalizeSize(src.folderSize, BRAND_DEFAULTS.folderSize),
    fileSize: normalizeSize(src.fileSize, BRAND_DEFAULTS.fileSize),
  };
}

/** Sanitizes a single field value the same way the whole-object sanitizer does. */
export function sanitizeField<K extends BrandKey>(key: K, value: unknown): BrandFields[K] {
  return sanitizeBrandFields({ [key]: value })[key];
}

export interface BrandState extends BrandFields {
  setField: <K extends BrandKey>(key: K, value: BrandFields[K]) => void;
  resetField: (key: BrandKey) => void;
  resetAll: () => void;
}

export type BrandStore = UseBoundStore<StoreApi<BrandState>>;

/**
 * Creates the branding store. `storage` is injectable for tests; the app uses the default
 * `localStorage` backend. Persisted data is sanitized on hydration and on version migration,
 * so older or corrupted values fall back to defaults instead of being dropped or applied raw.
 */
export function createBrandStore(storage?: StateStorage): BrandStore {
  return create<BrandState>()(
    persist(
      (set) => ({
        ...BRAND_DEFAULTS,
        setField: (key, value) => set({ [key]: sanitizeField(key, value) } as Partial<BrandFields>),
        resetField: (key) => set({ [key]: BRAND_DEFAULTS[key] } as Partial<BrandFields>),
        resetAll: () => set({ ...BRAND_DEFAULTS }),
      }),
      {
        name: BRAND_STORAGE_KEY,
        version: BRAND_STORAGE_VERSION,
        storage: createJSONStorage(() => storage ?? globalThis.localStorage),
        // Runs when the stored version differs. Older (v1) data is kept, not discarded.
        migrate: (persisted) => sanitizeBrandFields(persisted) as unknown as BrandState,
        merge: (persisted, current) => ({
          ...current,
          ...sanitizeBrandFields(persisted),
        }),
        partialize: (state) => sanitizeBrandFields(state) as unknown as BrandState,
      }
    )
  );
}

export const useBrandStore = createBrandStore();
