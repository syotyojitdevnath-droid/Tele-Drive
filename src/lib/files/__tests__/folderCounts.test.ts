import { describe, expect, it } from "vitest";
import type { TeleFile } from "../../types";
import { countFolderFiles, imageSequence, summarizeFileList } from "../folderCounts";

function item(partial: Partial<TeleFile> & Pick<TeleFile, "id" | "name" | "mime">): TeleFile {
  return {
    size: 100,
    folderPath: "/Camera",
    messageId: Number(partial.id.replace(/\D/g, "")) || 1,
    channelId: "chan",
    uploadedAt: 1,
    starred: false,
    trashed: false,
    ...partial,
  };
}

describe("folder counts — all files vs browser images", () => {
  it("counts 727 files as 718 images plus 9 non-images", () => {
    const files: TeleFile[] = [];
    for (let i = 0; i < 718; i++) {
      files.push(item({ id: `img${i}`, name: `p${i}.jpg`, mime: "image/jpeg", messageId: i + 1 }));
    }
    for (let i = 0; i < 9; i++) {
      files.push(item({ id: `doc${i}`, name: `n${i}.pdf`, mime: "application/pdf", messageId: 1000 + i }));
    }
    const counts = countFolderFiles(files, "/Camera");
    expect(counts.allFiles).toBe(727);
    expect(counts.images).toBe(718);
    expect(counts.nonImages).toBe(9);
    expect(summarizeFileList(files)).toEqual(counts);
  });

  it("viewer total is the full image sequence, not the first rendered page", () => {
    const files = Array.from({ length: 718 }, (_, i) =>
      item({ id: `img${i}`, name: `p${String(i).padStart(4, "0")}.jpg`, mime: "image/jpeg", messageId: i + 1, uploadedAt: 718 - i }),
    );
    const page = files.slice(0, 72);
    const sequence = imageSequence(files, "/Camera", {}, "name_asc");
    expect(sequence).toHaveLength(718);
    expect(sequence).not.toHaveLength(page.length);
    const opened = files[515];
    const index = sequence.findIndex((file) => file.id === opened.id);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(sequence.length).toBe(718);
  });

  it("follows the active sort instead of always sorting by name", () => {
    const files = [
      item({ id: "a", name: "b.jpg", mime: "image/jpeg", messageId: 1, uploadedAt: 10, size: 5 }),
      item({ id: "b", name: "a.jpg", mime: "image/jpeg", messageId: 2, uploadedAt: 20, size: 1 }),
    ];
    expect(imageSequence(files, "/Camera", {}, "name_asc").map((file) => file.id)).toEqual(["b", "a"]);
    expect(imageSequence(files, "/Camera", {}, "date_desc").map((file) => file.id)).toEqual(["b", "a"]);
    expect(imageSequence(files, "/Camera", {}, "date_asc").map((file) => file.id)).toEqual(["a", "b"]);
  });
});
