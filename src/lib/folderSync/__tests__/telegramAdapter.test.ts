import { describe, expect, it } from "vitest";
import { emptyManifest } from "@/lib/backup/manifest";
import { FloodWaitError } from "@/lib/folderSync/engine";
import { createTelegramSyncAdapter, manifestKeyFor } from "@/lib/folderSync/telegramAdapter";
import { fingerprintOf, jobKeyOf, type FolderPair, type SyncJob } from "@/lib/folderSync/types";
import { fakeTelegram } from "./fakes";

const root = "/storage/emulated/0/DCIM/Camera";
const pair: FolderPair = {
  id: "p1",
  sourceLabel: "Camera",
  sourceUri: root,
  targetChannelId: "-100",
  targetFolderPath: "/Phone",
  enabled: true,
  createdAt: 1,
};

function job(relPath: string, size = 10, mtimeMs = 500): SyncJob {
  const fingerprint = fingerprintOf({ size, mtimeMs });
  return {
    key: jobKeyOf(pair.id, relPath, fingerprint),
    pairId: pair.id,
    relPath,
    size,
    mtimeMs,
    fingerprint,
    absPath: `${root}/${relPath}`,
    status: "uploading",
    attempts: 1,
    retryAt: 0,
  };
}

const target = (remoteFolder: string) => ({ remoteFolder, isUpdate: false, pair });

describe("Telegram sync adapter: uploads", () => {
  it("uploads a new file, journals it as catalog-pending and adds it to the catalog", async () => {
    const tg = fakeTelegram();
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.uploader(state, pair).upload(job("nested/a.jpg"), target("/Phone/nested"));

    expect(tg.uploads).toHaveLength(1);
    expect(tg.uploads[0].folderPath).toBe("/Phone/nested");
    expect(tg.uploads[0].fileName).toBe("a.jpg");
    expect(tg.journal).toHaveLength(1);
    expect(tg.journal[0].key).toBe(manifestKeyFor(pair.id));
    expect(tg.journal[0].absPath).toBe(`${root}/nested/a.jpg`);
    expect(tg.journal[0].entry.catalogPending).toBe(true);
    expect(tg.files).toHaveLength(1);
    expect(tg.files[0]).toMatchObject({ name: "a.jpg", folderPath: "/Phone/nested", channelId: "-100" });
    expect(state.base.entries[`${root}/nested/a.jpg`]?.messageId).toBe(tg.files[0].messageId);
  });

  it("adopts an already-recorded version instead of uploading a second copy (crash recovery)", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = {
      mtimeMs: 500,
      size: 10,
      messageId: 77,
      folderPath: "/Phone",
      uploadedAt: "2026-12-01T00:00:00.000Z",
      catalogPending: true,
    };
    tg.manifests.set(key, base);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"));

    expect(tg.uploads).toHaveLength(0);
    expect(tg.files).toHaveLength(1);
    expect(tg.files[0].messageId).toBe(77);
  });

  it("does not add a catalog record twice when it is already present", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = {
      mtimeMs: 500,
      size: 10,
      messageId: 77,
      folderPath: "/Phone",
      uploadedAt: "x",
      catalogPending: true,
    };
    tg.manifests.set(key, base);
    tg.files.push({ id: "existing", name: "a.jpg", size: 10, mime: "image/jpeg", folderPath: "/Phone", messageId: 77, channelId: "-100", uploadedAt: 1 });
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"));
    expect(tg.files).toHaveLength(1);
  });

  it("keeps the previous message as a version when the file content changes", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = { mtimeMs: 500, size: 10, messageId: 77, folderPath: "/Phone", uploadedAt: "2026-12-01T00:00:00.000Z" };
    tg.manifests.set(key, base);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.uploader(state, pair).upload(job("a.jpg", 20, 900), target("/Phone"));

    expect(tg.uploads).toHaveLength(1);
    const entry = state.base.entries[`${root}/a.jpg`];
    expect(entry.messageId).not.toBe(77);
    expect(entry.versions?.[0]).toMatchObject({ messageId: 77, size: 10 });
    const lastJournal = tg.journal[tg.journal.length - 1];
    expect(lastJournal.entry.versions?.[0].messageId).toBe(77);
  });

  it("records nothing when the Telegram upload fails", async () => {
    const tg = fakeTelegram();
    tg.failUploadWith = new Error("network down");
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await expect(adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"))).rejects.toThrow("network down");
    expect(tg.journal).toHaveLength(0);
    expect(tg.files).toHaveLength(0);
    expect(state.base.entries).toEqual({});
  });

  it("passes FLOOD_WAIT through as the engine's FloodWaitError", async () => {
    const tg = fakeTelegram();
    tg.failUploadWith = new FloodWaitError(90);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await expect(adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"))).rejects.toBeInstanceOf(FloodWaitError);
  });

  it("refuses an upload result without a usable message id", async () => {
    const tg = fakeTelegram();
    const base = tg.deps.uploadFile;
    tg.deps = { ...tg.deps, uploadFile: async (input) => ({ ...(await base(input)), messageId: 0 }) };
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await expect(adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"))).rejects.toThrow(/message id/);
    expect(tg.journal).toHaveLength(0);
  });

  it("refuses a job without a source path", async () => {
    const tg = fakeTelegram();
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    const noPath = { ...job("a.jpg"), absPath: undefined };
    await expect(adapter.uploader(state, pair).upload(noPath, target("/Phone"))).rejects.toThrow(/Source path missing/);
  });
});

describe("Telegram sync adapter: catalog confirmation", () => {
  it("clears the pending mark only after the catalog save succeeds", async () => {
    const tg = fakeTelegram();
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    const uploader = adapter.uploader(state, pair);
    await uploader.upload(job("a.jpg"), target("/Phone"));
    expect(state.base.entries[`${root}/a.jpg`].catalogPending).toBe(true);

    tg.failSaveWith = new Error("index busy");
    await expect(uploader.confirmCatalog?.(pair)).rejects.toThrow("index busy");
    expect(state.base.entries[`${root}/a.jpg`].catalogPending).toBe(true);

    tg.failSaveWith = null;
    await uploader.confirmCatalog?.(pair);
    expect(state.base.entries[`${root}/a.jpg`].catalogPending).toBeUndefined();
    expect(tg.saves).toEqual([{ channelId: "-100", count: 1 }]);
    expect(state.dirty).toBe(true);
  });

  it("leaves a pending entry out of the snapshot so it is queued again", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/pending.jpg`] = { mtimeMs: 1, size: 1, messageId: 1, folderPath: "/Phone", uploadedAt: "x", catalogPending: true };
    base.entries[`${root}/done.jpg`] = { mtimeMs: 2, size: 2, messageId: 2, folderPath: "/Phone", uploadedAt: "x" };
    tg.manifests.set(key, base);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    expect(adapter.snapshot(state, pair).map((e) => e.relPath)).toEqual(["done.jpg"]);
  });

  it("marks the state dirty only when there is something to save", async () => {
    const tg = fakeTelegram();
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.finish(state);
    expect(tg.saveManifestCalls).toBe(0);
    await adapter.uploader(state, pair).upload(job("a.jpg"), target("/Phone"));
    expect(state.dirty).toBe(true);
    await adapter.finish(state);
    expect(tg.saveManifestCalls).toBe(1);
    expect(state.dirty).toBe(false);
  });
});

describe("Telegram sync adapter: snapshot, moves and job keys", () => {
  it("maps only the entries under the phone folder to relative paths", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = { mtimeMs: 1, size: 1, messageId: 1, folderPath: "/Phone", uploadedAt: "x" };
    base.entries[`${root}/x/b.mp4`] = { mtimeMs: 2, size: 2, messageId: 2, folderPath: "/Phone/x", uploadedAt: "x" };
    base.entries["/storage/emulated/0/Other/c.jpg"] = { mtimeMs: 3, size: 3, messageId: 3, folderPath: "/Phone", uploadedAt: "x" };
    tg.manifests.set(key, base);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    const snap = adapter.snapshot(state, pair).map((e) => e.relPath).sort();
    expect(snap).toEqual(["a.jpg", "x/b.mp4"]);
  });

  it("re-keys a moved file and persists the manifest, without uploading", async () => {
    const tg = fakeTelegram();
    const key = manifestKeyFor(pair.id);
    const base = emptyManifest(key);
    base.entries[`${root}/a.jpg`] = { mtimeMs: 1, size: 1, messageId: 9, folderPath: "/Phone", uploadedAt: "x" };
    tg.manifests.set(key, base);
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    await adapter.uploader(state, pair).applyMoves?.(pair, [
      { from: "a.jpg", to: "moved/a.jpg" },
    ]);
    expect(state.base.entries[`${root}/a.jpg`]).toBeUndefined();
    expect(state.base.entries[`${root}/moved/a.jpg`]?.messageId).toBe(9);
    expect(tg.uploads).toHaveLength(0);
    expect(tg.saveManifestCalls).toBe(1);
    expect(tg.manifests.get(key)?.entries[`${root}/moved/a.jpg`]?.messageId).toBe(9);
  });

  it("uses the pair, path and content version as the idempotency key", () => {
    expect(job("a.jpg").key).toBe(jobKeyOf(pair.id, "a.jpg", fingerprintOf({ size: 10, mtimeMs: 500 })));
  });
});

describe("Telegram sync adapter: strict confirmation", () => {
  it("does not confirm a batch when the saved catalog lacks a file this pass recorded", async () => {
    const tg = fakeTelegram();
    const adapter = createTelegramSyncAdapter(tg.deps);
    const state = await adapter.openPair(pair);
    const uploader = adapter.uploader(state, pair);
    await uploader.upload(job("a.jpg"), target("/Phone"));

    // The catalog changed under us (for example a remote reload) before the save.
    tg.files.length = 0;
    await expect(uploader.confirmCatalog?.(pair)).rejects.toThrow(/missing 1 uploaded file/);
    expect(state.base.entries[`${root}/a.jpg`].catalogPending).toBe(true);
  });
});
