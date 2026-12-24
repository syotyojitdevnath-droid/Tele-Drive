import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");

describe("setDynamicCss", () => {
  beforeEach(() => void vi.resetModules());
  afterEach(() => void vi.unstubAllGlobals());

  it("uses the CSS object model, which the security policy of the packaged app does not block", async () => {
    const replaceSync = vi.fn();
    const createElement = vi.fn();
    const existing = {};
    const document = { adoptedStyleSheets: [existing], createElement };
    vi.stubGlobal("document", document);
    vi.stubGlobal("CSSStyleSheet", class { replaceSync = replaceSync; });
    const { setDynamicCss } = await import("@/lib/runtime/dynamicStyles");
    setDynamicCss("brand", "a{}");
    setDynamicCss("brand", "b{}");
    expect(document.adoptedStyleSheets).toHaveLength(2);
    expect(document.adoptedStyleSheets[0]).toBe(existing);
    expect(replaceSync.mock.calls).toEqual([["a{}"], ["b{}"]]);
    expect(createElement).not.toHaveBeenCalled();
  });

  it("falls back to an element that carries the code of the policy", async () => {
    const element: Record<string, unknown> = {};
    vi.stubGlobal("CSSStyleSheet", undefined);
    vi.stubGlobal("document", {
      createElement: () => element,
      querySelector: () => ({ nonce: "123" }),
      head: { appendChild: vi.fn() },
    });
    const { setDynamicCss } = await import("@/lib/runtime/dynamicStyles");
    setDynamicCss("brand", "a{}");
    expect(element).toMatchObject({ id: "brand", nonce: "123", textContent: "a{}" });
  });
});

describe("security policy of the packaged app", () => {
  const { csp, devCsp } = JSON.parse(read("src-tauri/tauri.conf.json")).app.security;

  it("lets the player reach the video stream on every platform", () => {
    const protocol = /pub const SCHEME: &str = "([^"]+)"/.exec(read("src-tauri/src/media_stream.rs"))![1];
    for (const policy of [csp, devCsp]) {
      const media = /media-src ([^;]*)/.exec(policy)![1].split(" ");
      expect(media).toEqual(expect.arrayContaining([`${protocol}:`, `http://${protocol}.localhost`]));
    }
    expect(read("src/lib/media/mediaStream.ts")).toContain(`const PROTOCOL = "${protocol}"`);
  });

  it("applies Customize without a plain <style> element, which Tauri's policy would block", () => {
    expect(read("src/hooks/useBranding.ts")).not.toContain("createElement");
    expect(csp).not.toContain("unsafe-eval");
    expect(JSON.parse(read("src-tauri/tauri.conf.json")).app.security.dangerousDisableAssetCspModification).toBeUndefined();
  });
});

describe("Android release", () => {
  it("publishes a release build for phones, never a debug build", () => {
    const build = read(".github/workflows/build-android.yml");
    expect(build).toContain("default: 'release'");
    expect(build).toContain('BUILD_TYPE="release"');
    for (const workflow of [build, read(".github/workflows/release.yml")]) {
      expect(workflow).toContain("--target aarch64 --target armv7");
      expect(workflow).not.toMatch(/targets: .*(i686|x86_64)-linux-android/);
    }
  });

  it("shares only previews and offline files with other apps", () => {
    const paths = read("src-tauri/gen/android/app/src/main/res/xml/file_paths.xml");
    expect(paths).toContain('path="../preview_cache/"');
    expect(paths).toContain('path="../offline_files/"');
    expect(paths).not.toMatch(/root-path|files-path[^>]*path="\.?\.?\/?"/);
  });
});
