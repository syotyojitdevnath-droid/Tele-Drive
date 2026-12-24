/**
 * One short description of everything that is being sent right now, for the Android notification and
 * for deciding whether Android has to keep the app awake. It never contains a file name.
 */
import type { UploadItem } from "@/lib/types";

/** What Folder Sync is doing, as far as the notification needs it. */
export interface SyncActivity {
  /** A pass is scanning or uploading. */
  active: boolean;
  /** Files still to be uploaded, including the current one. */
  left: number;
  current: { sent: number; total: number } | null;
}

export type WaitingFor = "network" | "retry" | null;

export interface TransferSummary {
  /** Android must keep the app awake. */
  active: boolean;
  /** Something is waiting instead of sending. */
  waitingFor: WaitingFor;
  /** Uploads that are left, running ones included. */
  left: number;
  done: number;
  failed: number;
  /** 0–100, or null while the total is unknown. */
  percent: number | null;
  /** Bytes per second. */
  speed: number;
  /** Telegram asked for a break, or the network is slow and a part is being sent again. */
  slowed: boolean;
  source: "uploads" | "folder-sync";
}

function sentBytes(item: UploadItem): number {
  if (item.status === "done") return item.size;
  if (item.uploadedBytes) return Math.min(item.uploadedBytes, item.size);
  return Math.round((item.size * item.progress) / 100);
}

export function summarizeTransfers(queue: UploadItem[], sync: SyncActivity): TransferSummary {
  const running = queue.filter((item) => item.status === "uploading");
  const waiting = queue.filter((item) => item.status === "pending" && item.waitReason !== "paused");
  const left = running.length + waiting.length;
  const done = queue.filter((item) => item.status === "done").length;
  const failed = queue.filter((item) => item.status === "error").length;

  if (left > 0) {
    const counted = queue.filter((item) => item.status !== "error" && item.waitReason !== "paused");
    const total = counted.reduce((sum, item) => sum + item.size, 0);
    const sent = counted.reduce((sum, item) => sum + sentBytes(item), 0);
    const held = running.length === 0 && waiting.every((item) => item.waitReason);
    const waitingFor: WaitingFor = !held
      ? null
      : waiting.some((item) => item.waitReason === "network")
        ? "network"
        : "retry";
    return {
      active: true,
      waitingFor,
      left,
      done,
      failed,
      // 100 is shown only when Telegram has confirmed everything.
      percent: total > 0 ? Math.min(99, Math.floor((sent / total) * 100)) : null,
      speed: running.reduce((sum, item) => sum + (item.speed ?? 0), 0),
      slowed: running.length > 0 && running.every((item) => Boolean(item.error)),
      source: "uploads",
    };
  }

  const current = sync.current;
  return {
    active: sync.active,
    waitingFor: null,
    left: sync.active ? sync.left : 0,
    done,
    failed,
    percent: current && current.total > 0 ? Math.min(99, Math.floor((current.sent / current.total) * 100)) : null,
    speed: 0,
    slowed: false,
    source: sync.active ? "folder-sync" : "uploads",
  };
}
