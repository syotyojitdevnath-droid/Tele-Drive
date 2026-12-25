import { describe, expect, it } from "vitest";
import {
  INITIAL_RENDER_LIMIT,
  SCROLL_BATCH_SIZE,
  batchesToReveal,
  nextRenderLimit,
  shouldExpandForScroll,
} from "../progressiveWindow";

describe("progressive window — galleries past the first 72", () => {
  it("reaches all 718 images by appending batches, never replacing them", () => {
    let shown = INITIAL_RENDER_LIMIT;
    const seen = new Set<number>();
    for (let page = 0; page < shown; page++) seen.add(page);
    const steps = batchesToReveal(718);
    expect(steps).toBe(Math.ceil((718 - 72) / 72));
    for (let i = 0; i < steps; i++) {
      const next = nextRenderLimit(shown, 718);
      expect(next).toBeGreaterThan(shown);
      for (let page = shown; page < next; page++) seen.add(page);
      shown = next;
    }
    expect(shown).toBe(718);
    expect(seen.size).toBe(718);
    expect(nextRenderLimit(shown, 718)).toBe(718);
  });

  it("loads the next page when the user is near the bottom", () => {
    expect(
      shouldExpandForScroll({
        renderLimit: 72,
        total: 718,
        scrollTop: 400,
        clientHeight: 800,
        scrollHeight: 1200,
      }),
    ).toBe(true);
  });

  it("does not expand when the list is not at the bottom or already complete", () => {
    expect(
      shouldExpandForScroll({
        renderLimit: 72,
        total: 718,
        scrollTop: 0,
        clientHeight: 800,
        scrollHeight: 5000,
      }),
    ).toBe(false);
    expect(
      shouldExpandForScroll({
        renderLimit: 718,
        total: 718,
        scrollTop: 9000,
        clientHeight: 800,
        scrollHeight: 9800,
      }),
    ).toBe(false);
  });

  it("uses 72 as a window, not as a permanent total", () => {
    expect(SCROLL_BATCH_SIZE).toBe(72);
    expect(nextRenderLimit(72, 804)).toBe(144);
  });
});
