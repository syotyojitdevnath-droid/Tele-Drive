import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type VersionCheck = {
  ok: boolean;
  version: string;
  androidVersionCode: number;
  problems: string[];
};

type VersionModule = {
  checkVersions(options?: { tag?: string; read?: (rel: string) => string }): VersionCheck;
  expectedVersionCode(version: string): number;
  readRepoFile(rel: string): string;
};

// The same script the release workflows run, so the test and CI cannot disagree.
const versionCheck = createRequire(import.meta.url)("../../../scripts/version-check.cjs") as VersionModule;

describe("version consistency", () => {
  it("every version declaration in the repository matches", () => {
    const result = versionCheck.checkVersions();
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("the Android versionCode fallback is the code the Tauri CLI derives from the version", () => {
    const result = versionCheck.checkVersions();
    expect(result.androidVersionCode).toBe(versionCheck.expectedVersionCode(result.version));
  });

  it("the release version never goes below 0.1.7, so the Android versionCode never goes back to 1", () => {
    const result = versionCheck.checkVersions();
    expect(versionCheck.expectedVersionCode(result.version)).toBeGreaterThanOrEqual(1007);
  });

  it("derives versionCode as major * 1000000 + minor * 1000 + patch", () => {
    expect(versionCheck.expectedVersionCode("0.1.7")).toBe(1007);
    expect(versionCheck.expectedVersionCode("1.2.3")).toBe(1002003);
    expect(() => versionCheck.expectedVersionCode("1.2")).toThrow();
  });

  it("a release tag must be vX.Y.Z and match the project version", () => {
    const { version } = versionCheck.checkVersions();
    expect(versionCheck.checkVersions({ tag: `v${version}` }).ok).toBe(true);
    expect(versionCheck.checkVersions({ tag: "v9.9.9" }).ok).toBe(false);
    expect(versionCheck.checkVersions({ tag: version }).ok).toBe(false);
    expect(versionCheck.checkVersions({ tag: `v${version}-beta` }).ok).toBe(false);
  });

  it("reports a declaration that has drifted from package.json", () => {
    const read = (rel: string) =>
      rel === "src/lib/telegram/config.ts"
        ? versionCheck.readRepoFile(rel).replace(/APP_VERSION = "[^"]+"/, 'APP_VERSION = "0.0.1"')
        : versionCheck.readRepoFile(rel);
    const result = versionCheck.checkVersions({ read });
    expect(result.ok).toBe(false);
    expect(result.problems.some((p) => p.startsWith("src/lib/telegram/config.ts (APP_VERSION)"))).toBe(true);
  });

  it("reports an Android versionCode fallback that does not match the version", () => {
    const read = (rel: string) =>
      rel === "src-tauri/gen/android/app/build.gradle.kts"
        ? versionCheck.readRepoFile(rel).replace(/"tauri\.android\.versionCode",\s*"\d+"/, '"tauri.android.versionCode", "1"')
        : versionCheck.readRepoFile(rel);
    const result = versionCheck.checkVersions({ read });
    expect(result.ok).toBe(false);
    expect(result.problems.some((p) => p.includes("versionCode fallback is 1, expected"))).toBe(true);
  });
});
