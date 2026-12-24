import { describe, expect, it } from "vitest";
import { SETTLED_AGE_MS, StabilityTracker } from "@/lib/folderSync/stability";

describe("StabilityTracker", () => {
  it("does not call a file stable until its size and mtime have held for the window", () => {
    const t = new StabilityTracker(5000);
    expect(t.observe("a.mp4", 100, 1, 0)).toBe(false);
    expect(t.observe("a.mp4", 100, 1, 4000)).toBe(false);
    expect(t.observe("a.mp4", 100, 1, 5000)).toBe(true);
  });

  it("restarts the window when a file is still growing", () => {
    const t = new StabilityTracker(5000);
    t.observe("copying.mov", 100, 1, 0);
    expect(t.observe("copying.mov", 180, 2, 6000)).toBe(false);
    expect(t.observe("copying.mov", 180, 2, 10000)).toBe(false);
    expect(t.observe("copying.mov", 180, 2, 11000)).toBe(true);
  });

  it("accepts a file at first sight when nothing has written to it for a while", () => {
    const t = new StabilityTracker(5000);
    const now = 10_000_000;
    expect(t.observe("old.jpg", 100, now - SETTLED_AGE_MS, now)).toBe(true);
    expect(t.observe("new.jpg", 100, now - SETTLED_AGE_MS + 1, now)).toBe(false);
    expect(t.observe("unknown-time.jpg", 100, 0, now)).toBe(false);
  });

  it("waits for a file that changed while it was watched, even when its time is old", () => {
    const t = new StabilityTracker(5000);
    const now = 10_000_000;
    t.observe("restored.mov", 100, now - 90_000, now);
    expect(t.observe("restored.mov", 200, now - 80_000, now + 1000)).toBe(false);
    expect(t.observe("restored.mov", 200, now - 80_000, now + 6000)).toBe(true);
  });

  it("tracks each path independently", () => {
    const t = new StabilityTracker(1000);
    t.observe("a", 1, 1, 0);
    t.observe("b", 1, 1, 900);
    expect(t.observe("a", 1, 1, 1000)).toBe(true);
    expect(t.observe("b", 1, 1, 1000)).toBe(false);
  });
});
