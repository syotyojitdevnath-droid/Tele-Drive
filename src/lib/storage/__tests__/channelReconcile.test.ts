import { describe, expect, it } from "vitest";
import { selectMissingChannelFiles, fileFromChannelMessage } from "../channelReconcile";
import type { TeleFile } from "../../types";

function file(id: string, messageId: number, extra: Partial<TeleFile> = {}): TeleFile {
  return {
    id,
    name: `${id}.jpg`,
    size: 10,
    mime: "image/jpeg",
    folderPath: "/Picture",
    messageId,
    channelId: "1",
    uploadedAt: 1,
    starred: false,
    trashed: false,
    ...extra,
  };
}

describe("selectMissingChannelFiles", () => {
  it("keeps channel files the index does not list and skips tombstones and replaced versions", () => {
    const existing = [file("a", 1, { replacedMessageIds: [3] })];
    const found = [file("a", 1), file("b", 2), file("old", 3), file("c", 4)];
    const missing = selectMissingChannelFiles(existing, found, new Set([4]));
    expect(missing.map((item) => item.messageId)).toEqual([2]);
  });

  it("does not collapse two different message ids that share a name", () => {
    const found = [file("one", 8), file("two", 9, { name: "one.jpg" })];
    const missing = selectMissingChannelFiles([], found, new Set());
    expect(missing).toHaveLength(2);
  });
});

describe("fileFromChannelMessage", () => {
  it("reads a document caption", () => {
    const parsed = fileFromChannelMessage(
      {
        id: 15,
        date: 10,
        message: 'teledrive_file:{"folder":"/Picture"}',
        media: {
          document: {
            size: 20,
            mimeType: "image/jpeg",
            attributes: [{ className: "DocumentAttributeFilename", fileName: "a.jpg" }],
          },
        },
      },
      "9",
    );
    expect(parsed).toMatchObject({ name: "a.jpg", folderPath: "/Picture", messageId: 15, channelId: "9" });
  });

  it("ignores part messages and index text", () => {
    expect(fileFromChannelMessage({ id: 1, message: "teledrive_file_part:{}" }, "9")).toBeNull();
    expect(fileFromChannelMessage({ id: 2, message: "teledrive_index" }, "9")).toBeNull();
  });
});
