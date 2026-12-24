import { describe, expect, it } from "vitest";
import {
  folderName,
  normalizeDestination,
  percentDone,
  statusTone,
  suggestDestination,
} from "@/lib/folderSync/presentation";

describe("status colours", () => {
  it("classifies the statuses a user has to act on", () => {
    expect(statusTone("upToDate")).toBe("ok");
    expect(statusTone("uploading")).toBe("busy");
    expect(statusTone("paused")).toBe("attention");
    expect(statusTone("rateLimited")).toBe("attention");
    expect(statusTone("permissionNeeded")).toBe("problem");
    expect(statusTone("destinationUnavailable")).toBe("problem");
    expect(statusTone("idle")).toBe("idle");
  });
});

describe("folder names and destinations", () => {
  it("takes the last segment for both Android and Windows paths", () => {
    expect(folderName("/storage/emulated/0/DCIM/Camera")).toBe("Camera");
    expect(folderName("C:\\Users\\me\\Pictures\\")).toBe("Pictures");
    expect(folderName("")).toBe("");
  });

  it("suggests /Phone/<folder> and strips characters a folder name cannot use", () => {
    expect(suggestDestination("/storage/emulated/0/DCIM/Camera")).toBe("/Phone/Camera");
    expect(suggestDestination("/a/we:ird*name")).toBe("/Phone/weirdname");
    expect(suggestDestination("/")).toBe("/Phone");
  });

  it("normalizes a destination and rejects anything that could escape it", () => {
    expect(normalizeDestination("/Phone/x")).toBe("/Phone/x");
    expect(normalizeDestination("Phone//x/")).toBe("/Phone/x");
    expect(normalizeDestination("   ")).toBe("/");
    expect(normalizeDestination("/Phone/../secret")).toBeNull();
  });
});

describe("progress", () => {
  it("clamps to 0–100 and shows 0 for an unknown total", () => {
    expect(percentDone(50, 200)).toBe(25);
    expect(percentDone(300, 200)).toBe(100);
    expect(percentDone(1, 0)).toBe(0);
    expect(percentDone(1, Number.NaN)).toBe(0);
  });
});
