import { describe, expect, it } from "vitest";
import type { StateStorage } from "zustand/middleware";
import {
  BRAND_DEFAULTS,
  BRAND_STORAGE_KEY,
  createBrandStore,
  normalizeTextScale,
  sanitizeBrandFields,
} from "@/stores/brandStore";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  const storage: StateStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
  return { storage, data };
}

describe("brandStore: defaults and persistence", () => {
  it("starts from the defaults when nothing is stored", () => {
    const store = createBrandStore(memoryStorage().storage);
    expect(store.getState()).toMatchObject(BRAND_DEFAULTS);
  });

  it("persists every change and restores it in a new store (simulated app restart)", () => {
    const { storage, data } = memoryStorage();
    const first = createBrandStore(storage);
    first.getState().setField("primaryColor", "#1E88E5");
    first.getState().setField("textScale", 115);
    first.getState().setField("folderSize", "large");
    first.getState().setField("fileSize", "small");

    const saved = JSON.parse(data.get(BRAND_STORAGE_KEY) ?? "{}");
    expect(saved.version).toBe(2);
    expect(saved.state).toMatchObject({ primaryColor: "#1E88E5", textScale: 115, folderSize: "large", fileSize: "small" });

    const restarted = createBrandStore(storage);
    expect(restarted.getState()).toMatchObject({
      primaryColor: "#1E88E5",
      textScale: 115,
      folderSize: "large",
      fileSize: "small",
    });
  });

  it("does not persist action functions, only the brand fields", () => {
    const { storage, data } = memoryStorage();
    createBrandStore(storage).getState().setField("bgDark", "#101010");
    const saved = JSON.parse(data.get(BRAND_STORAGE_KEY) ?? "{}");
    expect(Object.keys(saved.state).sort()).toEqual(Object.keys(BRAND_DEFAULTS).sort());
  });
});

describe("brandStore: migration and corrupted data", () => {
  it("keeps version 1 data by migrating it instead of discarding it", () => {
    const v1 = JSON.stringify({ state: { primaryColor: "#123456", textScale: 120 }, version: 1 });
    const store = createBrandStore(memoryStorage({ [BRAND_STORAGE_KEY]: v1 }).storage);
    expect(store.getState().primaryColor).toBe("#123456");
    expect(store.getState().textScale).toBe(120);
    expect(store.getState().bgDark).toBe(BRAND_DEFAULTS.bgDark);
  });

  it("replaces invalid stored values with defaults and never keeps raw CSS", () => {
    const bad = JSON.stringify({
      state: {
        primaryColor: "red;}body{display:none}",
        bgLight: "#ZZZZZZ",
        textScale: 9999,
        folderSize: "huge",
        fileSize: 42,
      },
      version: 2,
    });
    const store = createBrandStore(memoryStorage({ [BRAND_STORAGE_KEY]: bad }).storage);
    expect(store.getState().primaryColor).toBe(BRAND_DEFAULTS.primaryColor);
    expect(store.getState().bgLight).toBe(BRAND_DEFAULTS.bgLight);
    expect(store.getState().textScale).toBe(150);
    expect(store.getState().folderSize).toBe("medium");
    expect(store.getState().fileSize).toBe("medium");
  });

  it("uses defaults when the stored JSON cannot be parsed", () => {
    const store = createBrandStore(memoryStorage({ [BRAND_STORAGE_KEY]: "{not json" }).storage);
    expect(store.getState()).toMatchObject(BRAND_DEFAULTS);
  });
});

describe("brandStore: setField, resetField, resetAll", () => {
  it("normalizes a valid color to upper case and rejects malformed colors", () => {
    const store = createBrandStore(memoryStorage().storage);
    store.getState().setField("primaryColor", "#1e88e5");
    expect(store.getState().primaryColor).toBe("#1E88E5");
    store.getState().setField("primaryColor", "#12345");
    expect(store.getState().primaryColor).toBe(BRAND_DEFAULTS.primaryColor);
  });

  it("resetField restores only that field's default", () => {
    const store = createBrandStore(memoryStorage().storage);
    store.getState().setField("textScale", 130);
    store.getState().setField("folderSize", "large");
    store.getState().resetField("textScale");
    expect(store.getState().textScale).toBe(BRAND_DEFAULTS.textScale);
    expect(store.getState().folderSize).toBe("large");
  });

  it("resetAll restores every default", () => {
    const store = createBrandStore(memoryStorage().storage);
    store.getState().setField("bgLight", "#FFF8E1");
    store.getState().setField("fileSize", "large");
    store.getState().resetAll();
    expect(store.getState()).toMatchObject(BRAND_DEFAULTS);
  });
});

describe("brandStore: value sanitizers", () => {
  it("rounds text scale to the 5% step and clamps it to 80–150", () => {
    expect(normalizeTextScale(112, 100)).toBe(110);
    expect(normalizeTextScale("115", 100)).toBe(115);
    expect(normalizeTextScale(10, 100)).toBe(80);
    expect(normalizeTextScale(400, 100)).toBe(150);
    expect(normalizeTextScale(Number.NaN, 100)).toBe(100);
    expect(normalizeTextScale(undefined, 90)).toBe(90);
  });

  it("returns a complete, valid object for any input", () => {
    expect(sanitizeBrandFields(null)).toEqual(BRAND_DEFAULTS);
    expect(sanitizeBrandFields("garbage")).toEqual(BRAND_DEFAULTS);
  });
});
