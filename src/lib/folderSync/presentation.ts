/**
 * Pure presentation helpers for the Folder Sync screens: status colours, default destinations and
 * progress numbers. Kept free of React so they can be tested directly.
 */
import type { PairStatus } from "@/lib/folderSync/store";
import { sanitizeTargetFolder } from "@/lib/folderSync/paths";

export type StatusTone = "ok" | "busy" | "attention" | "problem" | "idle";

/** Colour family for each status. The record is exhaustive, so a new status must be classified here. */
const TONE: Record<PairStatus, StatusTone> = {
  idle: "idle",
  scanning: "busy",
  uploading: "busy",
  upToDate: "ok",
  paused: "attention",
  waitingNetwork: "attention",
  catalogLoading: "attention",
  rateLimited: "attention",
  permissionNeeded: "problem",
  sourceMissing: "problem",
  destinationUnavailable: "problem",
  destinationMissing: "problem",
  unsupported: "problem",
  error: "problem",
};

export function statusTone(status: PairStatus): StatusTone {
  return TONE[status];
}

/** Last segment of a phone folder path, accepting "/" and "\\" separators. */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((p) => p.length > 0);
  return parts[parts.length - 1] ?? "";
}

/** Default TeleDrive folder for a phone folder: /Phone/<folder name>. */
export function suggestDestination(localPath: string): string {
  const name = folderName(localPath).replace(/[\\/:*?"<>|]/g, "").trim();
  return name ? `/Phone/${name}` : "/Phone";
}

/** Normalized TeleDrive folder path, or null when the path is unsafe. An empty input means the root. */
export function normalizeDestination(input: string): string | null {
  return sanitizeTargetFolder(input.trim());
}

/** Percent of a transfer done, 0–100. An unknown total shows 0. */
export function percentDone(sent: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((sent / total) * 100)));
}
