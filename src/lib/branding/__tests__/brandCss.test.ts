import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BRAND_DEFAULTS, type BrandFields } from "@/stores/brandStore";
import { GRID_CSS_VARS, buildBrandingCss } from "@/lib/branding/brandCss";

const withDefaults = (overrides: Partial<BrandFields>): BrandFields => ({ ...BRAND_DEFAULTS, ...overrides });

describe("buildBrandingCss: defaults", () => {
  it("emits no CSS at all when every value is the default", () => {
    expect(buildBrandingCss({ ...BRAND_DEFAULTS })).toBe("");
  });
});

describe("buildBrandingCss: colors", () => {
  it("redefines the primary role variables, Tailwind blue steps and mapped shades", () => {
    const css = buildBrandingCss(withDefaults({ primaryColor: "#1E88E5" }));
    expect(css).toContain(":root{");
    expect(css).toContain("--td-primary:#1E88E5");
    expect(css).toContain("--primary:#1E88E5");
    expect(css).toContain("--ring:#1E88E5");
    expect(css).toContain("--color-blue-600:var(--td-primary)");
    expect(css).toContain("--c-0B57D0:var(--td-primary)");
  });

  it("applies the dark background only inside html.dark", () => {
    const css = buildBrandingCss(withDefaults({ bgDark: "#101010" }));
    expect(css).toContain("html.dark{--background:#101010}");
    expect(css).not.toMatch(/:root\{[^}]*--background:#101010/);
  });

  it("applies the light background to :root and the surface variable", () => {
    const css = buildBrandingCss(withDefaults({ bgLight: "#FFF8E1" }));
    expect(css).toContain("--td-bg-light:#FFF8E1");
    expect(css).toContain("--background:#FFF8E1");
    expect(css).toContain("--c-surface:");
  });

  it("applies light and dark text colors in their own scopes", () => {
    const css = buildBrandingCss(withDefaults({ textLight: "#222222", textDark: "#F0F0F0" }));
    expect(css).toContain(":root{");
    expect(css).toContain("--foreground:#222222");
    expect(css).toContain("html.dark{--foreground:#F0F0F0}");
  });
});

describe("buildBrandingCss: grid sizes", () => {
  it("writes folder and file grid variables when sizes are not the default", () => {
    const css = buildBrandingCss(withDefaults({ folderSize: "small", fileSize: "large" }));
    expect(css).toContain(`${GRID_CSS_VARS.folderMin}:140px`);
    expect(css).toContain(`${GRID_CSS_VARS.folderCols}:3`);
    expect(css).toContain(`${GRID_CSS_VARS.fileMin}:300px`);
    expect(css).toContain(`${GRID_CSS_VARS.fileCols}:1`);
  });

  it("writes no grid variables for the default sizes, so the stylesheet fallbacks apply", () => {
    const css = buildBrandingCss(withDefaults({ textScale: 110 }));
    expect(css).not.toContain(GRID_CSS_VARS.folderMin);
    expect(css).not.toContain(GRID_CSS_VARS.fileMin);
  });

  it("FileBrowser reads exactly the variables and fallbacks that brandCss defines", () => {
    const source = readFileSync(fileURLToPath(new URL("../../../components/files/FileBrowser.tsx", import.meta.url)), "utf8");
    expect(source).toContain(`var(${GRID_CSS_VARS.folderCols},2)`);
    expect(source).toContain(`var(${GRID_CSS_VARS.folderMin},220px)`);
    expect(source).toContain(`var(${GRID_CSS_VARS.fileCols},2)`);
    expect(source).toContain(`var(${GRID_CSS_VARS.fileMin},210px)`);
  });
});

describe("buildBrandingCss: text size", () => {
  it("scales the root font size as a percentage", () => {
    expect(buildBrandingCss(withDefaults({ textScale: 115 }))).toContain("html{font-size:115%}");
  });

  it("does not touch the root font size at the default scale", () => {
    expect(buildBrandingCss(withDefaults({ primaryColor: "#1E88E5" }))).not.toContain("font-size");
  });
});

describe("buildBrandingCss: safety", () => {
  it("drops malicious color values instead of injecting CSS", () => {
    const css = buildBrandingCss({
      ...BRAND_DEFAULTS,
      primaryColor: "#000000;}body{display:none}",
      bgLight: "url(javascript:alert(1))",
    } as BrandFields);
    expect(css).toBe("");
    expect(css).not.toContain("display:none");
  });

  it("clamps out-of-range text scale values", () => {
    expect(buildBrandingCss(withDefaults({ textScale: 999 }))).toContain("html{font-size:150%}");
  });
});
