import { describe, expect, it } from "vitest";
import { fileCardHeight, gridColumnCount, rowOrigin, virtualRange } from "../virtualWindow";
import { layoutKeepsInnerScroll } from "../browserLayout";
import { summarizeFileList } from "../folderCounts";
import type { TeleFile } from "../../types";

describe("virtual window for large galleries", () => {
  it("mounts a bounded slice of 718 images and can still reach the last one", () => {
    const top = virtualRange({
      itemCount: 718,
      columns: 4,
      rowHeight: 208,
      gap: 16,
      scrollTop: 0,
      viewportHeight: 800,
    });
    expect(top.start).toBe(0);
    expect(top.end).toBeLessThan(120);
    expect(top.end).toBeGreaterThan(0);

    const stride = 208 + 16;
    const rows = Math.ceil(718 / 4);
    const bottom = virtualRange({
      itemCount: 718,
      columns: 4,
      rowHeight: 208,
      gap: 16,
      scrollTop: rows * stride,
      viewportHeight: 800,
    });
    expect(bottom.end).toBe(718);
    expect(bottom.start).toBeGreaterThan(600);
    expect(top.paddingTop + (top.end - top.start > 0 ? 1 : 0)).toBeGreaterThan(0);
    expect(top.paddingTop + top.paddingBottom).toBeLessThanOrEqual(top.totalHeight + stride);
  });

  it("uses two columns on a phone-width box and more on a wide box", () => {
    expect(gridColumnCount(390, 210, 16)).toBe(2);
    expect(gridColumnCount(1100, 210, 16)).toBeGreaterThan(2);
    expect(fileCardHeight(390)).toBeLessThan(fileCardHeight(1100));
  });

  it("places row 0 before a spacer that sits above the visible cards", () => {
    expect(rowOrigin(420, 200)).toBe(220);
    const shifted = virtualRange({
      itemCount: 718,
      columns: 2,
      rowHeight: 152,
      gap: 10,
      scrollTop: 220,
      viewportHeight: 640,
      offsetTop: 220,
    });
    expect(shifted.start).toBe(0);
    expect(shifted.end).toBeLessThan(40);
  });
});

describe("folder counts and scroll layout stay together", () => {
  it("counts every file and image, and the scroll shell does not cover the list", () => {
    const files: TeleFile[] = [
      ...Array.from({ length: 718 }, (_, i) => ({
        id: `img-${i}`,
        name: `p${i}.jpg`,
        size: 10,
        mime: "image/jpeg",
        folderPath: "/Photos",
        messageId: i + 1,
        channelId: "chan",
        uploadedAt: i,
        starred: false,
        trashed: false,
      })),
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `doc-${i}`,
        name: `n${i}.pdf`,
        size: 10,
        mime: "application/pdf",
        folderPath: "/Photos",
        messageId: 800 + i,
        channelId: "chan",
        uploadedAt: i,
        starred: false,
        trashed: false,
      })),
    ];
    expect(summarizeFileList(files)).toEqual({ allFiles: 727, images: 718, nonImages: 9 });
    expect(layoutKeepsInnerScroll()).toBe(true);
  });
});
