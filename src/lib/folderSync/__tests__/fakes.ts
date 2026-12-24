import { emptyManifest, type BackupManifestV2, type ManifestEntryV2 } from "@/lib/backup/manifest";
import type { TeleFile } from "@/lib/types";
import type { StateStorage } from "zustand/middleware";
import type { TelegramSyncDeps, UploadOutcome } from "@/lib/folderSync/telegramAdapter";

export function memoryStorage(initial?: Record<string, string>): StateStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

export interface FakeTelegram {
  deps: TelegramSyncDeps;
  files: TeleFile[];
  uploads: Array<{ fileName: string; absPath: string; folderPath: string; checkpointKey: string }>;
  saves: Array<{ channelId: string; count: number }>;
  manifests: Map<string, BackupManifestV2>;
  journal: Array<{ key: string; generation: number; absPath: string; entry: ManifestEntryV2 }>;
  saveManifestCalls: number;
  failUploadWith: unknown;
  failSaveWith: unknown;
  nextMessageId: number;
  afterUpload: (() => void) | null;
}

/** In-memory stand-ins for the Telegram upload, catalog and manifest primitives. */
export function fakeTelegram(): FakeTelegram {
  const fake: FakeTelegram = {
    deps: undefined as unknown as TelegramSyncDeps,
    files: [],
    uploads: [],
    saves: [],
    manifests: new Map(),
    journal: [],
    saveManifestCalls: 0,
    failUploadWith: null,
    failSaveWith: null,
    nextMessageId: 1000,
    afterUpload: null,
  };
  fake.deps = {
    loadManifest: async (key) => {
      const existing = fake.manifests.get(key);
      return existing ? structuredClone(existing) : emptyManifest(key);
    },
    saveManifest: async (key, manifest) => {
      fake.saveManifestCalls++;
      const next = manifest.generation + 1;
      fake.manifests.set(key, { ...structuredClone(manifest), generation: next });
      return next;
    },
    appendManifestEntry: async (key, generation, absPath, entry) => {
      fake.journal.push({ key, generation, absPath, entry: structuredClone(entry) });
    },
    uploadFile: async (input): Promise<UploadOutcome> => {
      if (fake.failUploadWith) throw fake.failUploadWith;
      fake.uploads.push({
        fileName: input.fileName,
        absPath: input.absPath,
        folderPath: input.folderPath,
        checkpointKey: input.checkpointKey,
      });
      input.onProgress(input.size, input.size);
      const messageId = fake.nextMessageId++;
      fake.afterUpload?.();
      return { messageId, hash: `hash-${messageId}` };
    },
    commitFile: async (_channelId, file) => {
      fake.files.push(file);
      return [...fake.files];
    },
    listFiles: () => fake.files,
    saveIndex: async (channelId, files) => {
      if (fake.failSaveWith) throw fake.failSaveWith;
      fake.saves.push({ channelId, count: files.length });
    },
    guessMime: () => "image/jpeg",
    now: () => 1_700_000_000_000,
  };
  return fake;
}
