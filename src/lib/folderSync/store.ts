/**
 * Persisted Folder Sync state: pair definitions, per-pair queues (only jobs that must survive a
 * restart) and per-pair runtime summaries. The file manifest lives in the app's manifest store
 * (see telegramAdapter.ts), not here, so this state stays small.
 */
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  addPair,
  removePairDefinition,
  setPairEnabled,
  updatePair,
  type AddPairResult,
  type NewPairInput,
  type PairChange,
} from "@/lib/folderSync/pairs";
import type { FolderPair, JobStatus, SyncJob } from "@/lib/folderSync/types";

export const FOLDER_SYNC_STORAGE_KEY = "teledrive-folder-sync";
export const FOLDER_SYNC_STORAGE_VERSION = 1;

/** The shape `partialize` writes. `migrate` and `merge` both start from it. */
type PersistedFolderSync = {
  keepWatching: boolean;
  pairs: FolderPair[];
  queues: Record<string, SyncJob[]>;
  runtime: Record<string, PairRuntime>;
};

export type PairStatus =
  | "idle"
  | "scanning"
  | "uploading"
  | "upToDate"
  | "paused"
  | "waitingNetwork"
  | "catalogLoading"
  | "rateLimited"
  | "permissionNeeded"
  /** The phone folder was moved, renamed or deleted. */
  | "sourceMissing"
  | "destinationUnavailable"
  /** The TeleDrive folder was moved, renamed or deleted. */
  | "destinationMissing"
  | "unsupported"
  | "error";

/**
 * How new files are noticed while TeleDrive runs: "live" when Android reports changes for the whole
 * folder, "partial" when it does so only for a part of a very large one.
 */
export type WatchMode = "live" | "partial";

export interface PairCounts {
  pending: number;
  uploaded: number;
  unchanged: number;
  skipped: number;
  failed: number;
}

export interface PairRuntime {
  status: PairStatus;
  lastScanAt: number | null;
  lastSuccessAt: number | null;
  lastError: string | null;
  pausedUntil: number | null;
  counts: PairCounts;
  current: { fileName: string; sent: number; total: number } | null;
  /** Fingerprint of the folder after the last complete sync. */
  signature: string | null;
  watch: WatchMode | null;
}

export const EMPTY_COUNTS: PairCounts = { pending: 0, uploaded: 0, unchanged: 0, skipped: 0, failed: 0 };

export function defaultRuntime(): PairRuntime {
  return {
    status: "idle",
    lastScanAt: null,
    lastSuccessAt: null,
    lastError: null,
    pausedUntil: null,
    counts: { ...EMPTY_COUNTS },
    current: null,
    signature: null,
    watch: null,
  };
}

const JOB_STATUSES: readonly JobStatus[] = ["pending", "uploading", "uploaded", "failed"];
const PAIR_STATUSES: readonly PairStatus[] = [
  "idle", "scanning", "uploading", "upToDate", "paused", "waitingNetwork", "catalogLoading", "rateLimited",
  "permissionNeeded", "sourceMissing", "destinationUnavailable", "destinationMissing", "unsupported", "error",
];

function isFolderPair(value: unknown): value is FolderPair {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" && v.id.length > 0 &&
    typeof v.sourceLabel === "string" &&
    typeof v.sourceUri === "string" && v.sourceUri.length > 0 &&
    typeof v.targetChannelId === "string" && v.targetChannelId.length > 0 &&
    typeof v.targetFolderPath === "string" &&
    typeof v.enabled === "boolean" &&
    typeof v.createdAt === "number"
  );
}

function isSyncJobRecord(value: unknown): value is SyncJob {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.key === "string" &&
    typeof v.pairId === "string" &&
    typeof v.relPath === "string" &&
    typeof v.size === "number" &&
    typeof v.mtimeMs === "number" &&
    typeof v.fingerprint === "string" &&
    typeof v.status === "string" && (JOB_STATUSES as readonly string[]).includes(v.status) &&
    typeof v.attempts === "number" &&
    typeof v.retryAt === "number"
  );
}

function sanitizeCounts(value: unknown): PairCounts {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
  return { pending: num(v.pending), uploaded: num(v.uploaded), unchanged: num(v.unchanged), skipped: num(v.skipped), failed: num(v.failed) };
}

function sanitizeRuntime(value: unknown): PairRuntime {
  const base = defaultRuntime();
  if (!value || typeof value !== "object") return base;
  const v = value as Record<string, unknown>;
  const time = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
  return {
    status: typeof v.status === "string" && (PAIR_STATUSES as readonly string[]).includes(v.status)
      ? (v.status as PairStatus)
      : base.status,
    lastScanAt: time(v.lastScanAt),
    lastSuccessAt: time(v.lastSuccessAt),
    lastError: typeof v.lastError === "string" ? v.lastError.slice(0, 500) : null,
    pausedUntil: time(v.pausedUntil),
    counts: sanitizeCounts(v.counts),
    current: null,
    signature: typeof v.signature === "string" ? v.signature : null,
    // Watching ends with the app, so it is never true right after a start.
    watch: null,
  };
}

export interface FolderSyncState {
  /** The user wants new files to be noticed while TeleDrive is in the background (Android). */
  keepWatching: boolean;
  /** Whether Android currently allows that. Null while it is off or not known. */
  isWatchingAllowed: boolean | null;
  pairs: FolderPair[];
  queues: Record<string, SyncJob[]>;
  runtime: Record<string, PairRuntime>;
  addPair(input: NewPairInput, id: string, now: number): AddPairResult;
  removePair(id: string): void;
  /** Reconnects a pair to another phone folder address or sends its new files to another folder. */
  changePair(id: string, change: PairChange): AddPairResult;
  setEnabled(id: string, enabled: boolean): void;
  setKeepWatching(on: boolean): void;
  setWatchingAllowed(allowed: boolean | null): void;
  patchRuntime(id: string, patch: Partial<PairRuntime>): void;
  setQueue(id: string, jobs: SyncJob[]): void;
}

function persistableQueue(jobs: SyncJob[]): SyncJob[] {
  // Pending jobs are rediscovered by the next scan, so only in-flight and failed work is kept.
  return jobs.filter((j) => j.status !== "pending" && j.status !== "uploaded");
}

/** Factory so tests can use an in-memory storage backend. */
export function createFolderSyncStore(storage?: StateStorage) {
  return create<FolderSyncState>()(
    persist(
      (set, get) => ({
        keepWatching: false,
        isWatchingAllowed: null,
        pairs: [],
        queues: {},
        runtime: {},
        addPair(input, id, now) {
          const result = addPair(get().pairs, input, id, now);
          if (result.ok) {
            set((s) => ({ pairs: result.pairs, runtime: { ...s.runtime, [result.pair.id]: defaultRuntime() } }));
          }
          return result;
        },
        removePair(id) {
          set((s) => {
            const queues = { ...s.queues };
            const runtime = { ...s.runtime };
            delete queues[id];
            delete runtime[id];
            return { pairs: removePairDefinition(s.pairs, id), queues, runtime };
          });
        },
        changePair(id, change) {
          const result = updatePair(get().pairs, id, change);
          if (result.ok) set({ pairs: result.pairs });
          return result;
        },
        setEnabled(id, enabled) {
          set((s) => ({ pairs: setPairEnabled(s.pairs, id, enabled) }));
        },
        setKeepWatching(on) {
          set({ keepWatching: on });
        },
        setWatchingAllowed(allowed) {
          if (get().isWatchingAllowed !== allowed) set({ isWatchingAllowed: allowed });
        },
        patchRuntime(id, patch) {
          // A pass can end after its pair was removed.
          if (!get().pairs.some((p) => p.id === id)) return;
          set((s) => ({
            runtime: { ...s.runtime, [id]: { ...(s.runtime[id] ?? defaultRuntime()), ...patch } },
          }));
        },
        setQueue(id, jobs) {
          set((s) => ({ queues: { ...s.queues, [id]: jobs } }));
        },
      }),
      {
        name: FOLDER_SYNC_STORAGE_KEY,
        version: FOLDER_SYNC_STORAGE_VERSION,
        // Version 1 is the first layout, so there is nothing to convert yet. A future version bump lands
        // here instead of zustand discarding the saved pairs and queues. `merge` still validates each field.
        migrate: (persisted) => persisted as PersistedFolderSync,
        storage: createJSONStorage(() => storage ?? globalThis.localStorage),
        partialize: (s) => ({
          keepWatching: s.keepWatching,
          pairs: s.pairs,
          queues: Object.fromEntries(
            Object.entries(s.queues).map(([id, jobs]) => [id, persistableQueue(jobs)]),
          ),
          runtime: Object.fromEntries(
            Object.entries(s.runtime).map(([id, r]) => [id, { ...r, current: null, watch: null }]),
          ),
        }),
        merge: (persisted, current) => {
          const p = (persisted && typeof persisted === "object" ? persisted : {}) as Record<string, unknown>;
          const pairs = Array.isArray(p.pairs) ? p.pairs.filter(isFolderPair) : [];
          const ids = new Set(pairs.map((x) => x.id));
          const queues: Record<string, SyncJob[]> = {};
          if (p.queues && typeof p.queues === "object") {
            for (const [id, jobs] of Object.entries(p.queues as Record<string, unknown>)) {
              if (!ids.has(id) || !Array.isArray(jobs)) continue;
              queues[id] = jobs.filter(isSyncJobRecord).filter((j) => j.pairId === id);
            }
          }
          const runtime: Record<string, PairRuntime> = {};
          if (p.runtime && typeof p.runtime === "object") {
            for (const [id, r] of Object.entries(p.runtime as Record<string, unknown>)) {
              if (ids.has(id)) runtime[id] = sanitizeRuntime(r);
            }
          }
          return { ...current, keepWatching: p.keepWatching === true, pairs, queues, runtime };
        },
      },
    ),
  );
}

export const useFolderSyncStore: UseBoundStore<StoreApi<FolderSyncState>> = createFolderSyncStore();
