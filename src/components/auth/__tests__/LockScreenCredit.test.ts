/**
 * Contract test for the lock-screen developer credit (Requirement 1).
 *
 * The project has no DOM test environment (no jsdom / testing-library), so this
 * checks the source of LockScreen directly: the exact credit text, its placement in
 * the footer next to "Forgot passcode?", and the footer layout rules that keep both
 * elements tappable on short and tall screens. Visual placement still needs a device check.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  fileURLToPath(new URL("../LockScreen.tsx", import.meta.url)),
  "utf8",
);

describe("LockScreen developer credit", () => {
  it("renders the exact credit text exactly once", () => {
    const occurrences = source.split("Developed by Syotyojit Dev Nath Ovi").length - 1;
    expect(occurrences).toBe(1);
  });

  it("places the credit in the same footer as the forgot-passcode action, after it", () => {
    const footerStart = source.indexOf("Footer: Forgot Passcode recovery action");
    const forgotButton = source.indexOf("security.lockScreen.forgot");
    const credit = source.indexOf('data-testid="lock-screen-developer-credit"');
    const recoveryModal = source.indexOf("Forgot Passcode Recovery Modal");

    expect(footerStart).toBeGreaterThan(-1);
    expect(forgotButton).toBeGreaterThan(footerStart);
    expect(credit).toBeGreaterThan(forgotButton);
    expect(credit).toBeLessThan(recoveryModal);
  });

  it("stacks the footer items vertically and respects the bottom safe area", () => {
    const footerLine = source
      .split("\n")
      .find((line) => line.includes("gap-1.5") && line.includes("justify-center"));
    expect(footerLine).toBeDefined();
    expect(footerLine).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(footerLine).toContain("gap-1.5");
  });

  it("keeps the credit non-interactive so it can never block the forgot-passcode tap target", () => {
    const creditLine = source
      .split("\n")
      .slice(source.split("\n").findIndex((l) => l.includes("lock-screen-developer-credit")))
      .slice(0, 3)
      .join("\n");
    expect(creditLine).toContain("pointer-events-none");
    expect(creditLine).toContain("select-none");
  });

  it("uses a text size that follows the Customize text-scale (rem, not px)", () => {
    const creditLine = source
      .split("\n")
      .slice(source.split("\n").findIndex((l) => l.includes("lock-screen-developer-credit")))
      .slice(0, 3)
      .join("\n");
    expect(creditLine).toContain("text-[0.625rem]");
    expect(creditLine).not.toMatch(/text-\[\d+px\]/);
  });
});
