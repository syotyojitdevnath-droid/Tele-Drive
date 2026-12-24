import {
  BRAND_DEFAULTS,
  FOLDER_MIN_PX,
  FILE_MIN_PX,
  GRID_COLS_MOBILE,
  sanitizeBrandFields,
  type BrandFields,
} from "@/stores/brandStore";

/**
 * CSS custom properties that the file browser reads for its grid density. Keep these names in
 * sync with the `var(...)` references in FileBrowser.tsx (checked by brandCss tests).
 */
export const GRID_CSS_VARS = {
  folderMin: "--td-folder-min",
  folderCols: "--td-folder-cols",
  fileMin: "--td-file-min",
  fileCols: "--td-file-cols",
} as const;

type Role = "primary" | "bgLight" | "bgDark" | "textLight" | "textDark";

/**
 * The UI classes reference CSS variables (e.g. `bg-[color:var(--c-0B57D0)]`, see
 * scripts/apply-brand-vars.py). Each original color is mapped to a role; when the user picks
 * a new color for a role, the variables of that role are redefined here, so one picker
 * re-themes every shade. Defaults live in src/styles/brand-defaults.css.
 */
const COLOR_MAP: Record<string, { role: Role; css: string }> = {
  // primary / accent
  "0B57D0": { role: "primary", css: "var(--td-primary)" },
  "1A73E8": { role: "primary", css: "var(--td-primary)" },
  "0842A0": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 80%, black)" },
  "1558B0": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 80%, black)" },
  "8AB4F8": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 55%, white)" },
  A8C7FA: { role: "primary", css: "color-mix(in srgb, var(--td-primary) 55%, white)" },
  C2E7FF: { role: "primary", css: "color-mix(in srgb, var(--td-primary) 16%, white)" },
  D3E3FD: { role: "primary", css: "color-mix(in srgb, var(--td-primary) 16%, white)" },
  E8F0FE: { role: "primary", css: "color-mix(in srgb, var(--td-primary) 10%, white)" },
  EDF2FC: { role: "primary", css: "color-mix(in srgb, var(--td-primary) 10%, white)" },
  "063177": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 60%, black)" },
  "004A77": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 45%, black)" },
  "001D35": { role: "primary", css: "color-mix(in srgb, var(--td-primary) 30%, black)" },
  // light background
  F8FAFD: { role: "bgLight", css: "var(--td-bg-light)" },
  F0F4F9: { role: "bgLight", css: "color-mix(in srgb, var(--td-bg-light) 95%, black)" },
  // dark background
  "000000": { role: "bgDark", css: "var(--td-bg-dark)" },
  "0A0A0A": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 96%, white)" },
  "060709": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 98%, white)" },
  "0C0D0F": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 95%, white)" },
  "0E1015": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 94%, white)" },
  "111214": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 93%, white)" },
  "141518": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 92%, white)" },
  "161719": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 91%, white)" },
  "1F2124": { role: "bgDark", css: "color-mix(in srgb, var(--td-bg-dark) 88%, white)" },
  // light text
  "1F1F1F": { role: "textLight", css: "var(--td-text-light)" },
  "444746": { role: "textLight", css: "color-mix(in srgb, var(--td-text-light) 80%, white)" },
  "747775": { role: "textLight", css: "color-mix(in srgb, var(--td-text-light) 60%, white)" },
  "5F6368": { role: "textLight", css: "color-mix(in srgb, var(--td-text-light) 65%, white)" },
  // dark text
  E3E3E3: { role: "textDark", css: "var(--td-text-dark)" },
  C4C7C5: { role: "textDark", css: "color-mix(in srgb, var(--td-text-dark) 85%, black)" },
  "8E918F": { role: "textDark", css: "color-mix(in srgb, var(--td-text-dark) 65%, black)" },
  "9AA0A6": { role: "textDark", css: "color-mix(in srgb, var(--td-text-dark) 68%, black)" },
};

type RoleKey = Role;

const ROLE_FIELD: Record<RoleKey, keyof BrandFields> = {
  primary: "primaryColor",
  bgLight: "bgLight",
  bgDark: "bgDark",
  textLight: "textLight",
  textDark: "textDark",
};

function isChanged(role: RoleKey, s: BrandFields): boolean {
  const key = ROLE_FIELD[role];
  return String(s[key]).toLowerCase() !== String(BRAND_DEFAULTS[key]).toLowerCase();
}

/** Black or white, whichever reads better on top of the given hex color. */
function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#111111" : "#ffffff";
}

/** Tailwind palette steps for the primary color (replaces the default `blue-*` palette). */
const PRIMARY_STEPS: Array<[string, string]> = [
  ["50", "color-mix(in srgb, var(--td-primary) 8%, white)"],
  ["100", "color-mix(in srgb, var(--td-primary) 16%, white)"],
  ["200", "color-mix(in srgb, var(--td-primary) 30%, white)"],
  ["300", "color-mix(in srgb, var(--td-primary) 50%, white)"],
  ["400", "color-mix(in srgb, var(--td-primary) 72%, white)"],
  ["500", "color-mix(in srgb, var(--td-primary) 90%, white)"],
  ["600", "var(--td-primary)"],
  ["700", "color-mix(in srgb, var(--td-primary) 82%, black)"],
  ["800", "color-mix(in srgb, var(--td-primary) 66%, black)"],
  ["900", "color-mix(in srgb, var(--td-primary) 50%, black)"],
  ["950", "color-mix(in srgb, var(--td-primary) 34%, black)"],
];

/** The color of the named theme token when the user changes this role. See :root and .dark in index.css. */
const lighter = (name: string, percent: number) => `color-mix(in srgb, var(--td-${name}) ${percent}%, white)`;
const darker = (name: string, percent: number) => `color-mix(in srgb, var(--td-${name}) ${percent}%, black)`;

/** Cards, menus and the main content area. They are separate tokens from the `--c-*` shades above. */
const THEME_TOKENS: Record<Role, Record<string, string>> = {
  bgLight: {
    background: "var(--td-bg-light)",
    sidebar: "var(--td-bg-light)",
    surface: lighter("bg-light", 35),
    card: lighter("bg-light", 35),
    popover: lighter("bg-light", 35),
    muted: darker("bg-light", 95),
    secondary: darker("bg-light", 95),
    input: darker("bg-light", 95),
  },
  bgDark: {
    background: "var(--td-bg-dark)",
    sidebar: "var(--td-bg-dark)",
    surface: lighter("bg-dark", 96),
    card: lighter("bg-dark", 93),
    popover: lighter("bg-dark", 92),
    muted: lighter("bg-dark", 92),
    secondary: lighter("bg-dark", 92),
    input: lighter("bg-dark", 91),
  },
  textLight: {
    foreground: "var(--td-text-light)",
    "card-foreground": "var(--td-text-light)",
    "popover-foreground": "var(--td-text-light)",
    "sidebar-foreground": "var(--td-text-light)",
    "muted-foreground": lighter("text-light", 80),
  },
  textDark: {
    foreground: "var(--td-text-dark)",
    "card-foreground": "var(--td-text-dark)",
    "popover-foreground": "var(--td-text-dark)",
    "sidebar-foreground": "var(--td-text-dark)",
    "secondary-foreground": darker("text-dark", 85),
    "muted-foreground": darker("text-dark", 65),
  },
  // Handled in buildBrandingCss, because its text color depends on the brightness of the choice.
  primary: {},
};

export function buildBrandingCss(input: BrandFields): string {
  // Every value is validated here as well, so raw persisted data never reaches the stylesheet.
  const s = sanitizeBrandFields(input);
  const changed = (Object.keys(ROLE_FIELD) as RoleKey[]).filter((r) => isChanged(r, s));
  const root: string[] = [];
  const light: string[] = [];
  const dark: string[] = [];
  const extra: string[] = [];

  if (changed.length > 0) {
    root.push(
      `--td-primary:${s.primaryColor}`,
      `--td-bg-light:${s.bgLight}`,
      `--td-bg-dark:${s.bgDark}`,
      `--td-text-light:${s.textLight}`,
      `--td-text-dark:${s.textDark}`
    );
    for (const [hex, { role, css }] of Object.entries(COLOR_MAP)) {
      if (changed.includes(role)) root.push(`--c-${hex.toUpperCase()}:${css}`);
    }
    if (changed.includes("bgLight")) {
      root.push(`--c-surface:${lighter("bg-light", 35)}`);
    }
    // Each theme gets its own block. Light colors on :root would also replace those of dark mode.
    for (const role of changed) {
      const block = role === "bgDark" || role === "textDark" ? dark : light;
      for (const [token, css] of Object.entries(THEME_TOKENS[role])) block.push(`--${token}:${css}`);
    }
    if (changed.includes("primary")) {
      const fg = readableOn(s.primaryColor);
      const v =
        `--primary:${s.primaryColor};--primary-foreground:${fg};--ring:${s.primaryColor};` +
        `--sidebar-primary:${s.primaryColor};--sidebar-primary-foreground:${fg};--sidebar-ring:${s.primaryColor}`;
      root.push(v);
      dark.push(v);
      for (const [step, css] of PRIMARY_STEPS) root.push(`--color-blue-${step}:${css}`);
    }
  }

  if (s.folderSize !== BRAND_DEFAULTS.folderSize) {
    root.push(
      `${GRID_CSS_VARS.folderMin}:${FOLDER_MIN_PX[s.folderSize]}px`,
      `${GRID_CSS_VARS.folderCols}:${GRID_COLS_MOBILE[s.folderSize]}`
    );
  }
  if (s.fileSize !== BRAND_DEFAULTS.fileSize) {
    root.push(
      `${GRID_CSS_VARS.fileMin}:${FILE_MIN_PX[s.fileSize]}px`,
      `${GRID_CSS_VARS.fileCols}:${GRID_COLS_MOBILE[s.fileSize]}`
    );
  }

  // index.html sets a fixed page color, so that the start is not white. It must follow as well.
  if (changed.includes("bgLight")) extra.push(`html:not(.dark){background:${s.bgLight}}`);
  if (changed.includes("bgDark")) extra.push(`html.dark{background:${s.bgDark}}`);
  if (s.textScale !== BRAND_DEFAULTS.textScale) {
    extra.push(`html{font-size:${s.textScale}%}`);
  }

  const out: string[] = [];
  if (root.length) out.push(`:root{${root.join(";")}}`);
  if (light.length) out.push(`html:not(.dark){${light.join(";")}}`);
  if (dark.length) out.push(`html.dark{${dark.join(";")}}`);
  return [...out, ...extra].join("\n");
}
