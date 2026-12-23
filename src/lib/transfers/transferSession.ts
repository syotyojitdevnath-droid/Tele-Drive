/**
 * Tells Android when uploads start, how far they are and when they end.
 *
 * Android keeps the app awake only while this session reports. It therefore reports regularly, also
 * when nothing changes, and it ends as soon as there is nothing left to send. All dependencies are
 * passed in, so the timing rules can be tested without a phone.
 */
import type { ServiceState, TransferRoute, UploadReport } from "@/lib/native/androidBridge";
import type { TransferSummary } from "@/lib/transfers/summary";

export interface SessionTexts {
  title(summary: TransferSummary): string;
  text(summary: TransferSummary): string;
  /** The end result, or null when there is nothing worth a message. */
  result(done: number, failed: number): { title: string; text: string } | null;
}

export interface SessionDeps {
  report(report: UploadReport): Promise<ServiceState>;
  finish(end: { pending: number; title?: string; text?: string; route?: TransferRoute }): Promise<void>;
  texts: SessionTexts;
  /** Uploads that are left although nothing is active, for example paused ones. */
  pendingUploads(): number;
  now(): number;
  setTimer(run: () => void, delayMs: number): unknown;
  clearTimer(timer: unknown): void;
  onRefused?(reason: string): void;
  log?(message: string, error?: unknown): void;
}

/** At most one notification update a second. Android drops faster ones. */
const REPORT_EVERY_MS = 1_000;
/** Android ends the session after three minutes of silence, so a sign of life is sent much earlier. */
const HEARTBEAT_MS = 15_000;
/** Between two files there is a short gap with nothing active. */
const SETTLE_MS = 2_000;
/** Without a network for this long, the app may sleep. A scheduled job continues later. */
export const NETWORK_PATIENCE_MS = 15 * 60_000;

export class TransferSession {
  private open = false;
  private refused = false;
  private lastReportAt = -Infinity;
  private waitingSince: number | null = null;
  /** The network stayed away too long. Stays set until something else than the network is awaited. */
  private gaveUpOnNetwork = false;
  private latest: TransferSummary | null = null;
  private timer: unknown = null;
  private endTimer: unknown = null;
  private base = { done: 0, failed: 0 };

  constructor(private readonly deps: SessionDeps) {}

  /** True while Android has been asked to keep the app awake. */
  get isOpen(): boolean {
    return this.open;
  }

  /** True while Android refuses to keep the app awake, although it was asked to. */
  get isRefused(): boolean {
    return this.refused;
  }

  update(summary: TransferSummary): void {
    const previous = this.latest;
    this.latest = summary;
    if (!summary.active) {
      if (this.open) this.scheduleEnd();
      return;
    }
    this.cancelEnd();
    if (summary.waitingFor === "network") {
      if (this.gaveUpOnNetwork) return;
      this.waitingSince ??= this.deps.now();
      if (this.deps.now() - this.waitingSince >= NETWORK_PATIENCE_MS) {
        this.gaveUpOnNetwork = true;
        this.end(false);
        return;
      }
    } else {
      this.waitingSince = null;
      this.gaveUpOnNetwork = false;
    }
    if (!this.open) {
      this.open = true;
      this.base = { done: summary.done, failed: summary.failed };
      this.send();
      return;
    }
    const changedState = previous?.waitingFor !== summary.waitingFor || previous?.left !== summary.left;
    const wait = REPORT_EVERY_MS - (this.deps.now() - this.lastReportAt);
    if (changedState || wait <= 0) this.send();
    else this.sendIn(wait);
  }

  /** The app is visible again, which is when Android allows a start that it refused before. */
  appBecameVisible(): void {
    if (this.open && this.refused) this.send();
  }

  /** Ends the session now, for example on logout. */
  stop(): void {
    this.cancelEnd();
    if (this.open) this.end(false);
  }

  private sendIn(delayMs: number): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      if (this.open && this.latest) this.update(this.latest);
    }, delayMs);
  }

  private send(): void {
    const summary = this.latest;
    if (!summary) return;
    this.lastReportAt = this.deps.now();
    this.sendIn(HEARTBEAT_MS);
    void this.deps
      .report({
        title: this.deps.texts.title(summary),
        text: this.deps.texts.text(summary),
        percent: summary.percent,
        waiting: summary.waitingFor !== null,
        pending: this.deps.pendingUploads(),
        route: summary.source === "folder-sync" ? "folder-sync" : "transfers",
      })
      .then((state) => {
        const wasRefused = this.refused;
        this.refused = !state.running;
        if (this.refused && !wasRefused) this.deps.onRefused?.(state.reason ?? "unknown");
      })
      .catch((err) => this.deps.log?.("could not report the upload state", err));
  }

  private scheduleEnd(): void {
    if (this.endTimer !== null) return;
    this.endTimer = this.deps.setTimer(() => {
      this.endTimer = null;
      this.end(true);
    }, SETTLE_MS);
  }

  private cancelEnd(): void {
    if (this.endTimer === null) return;
    this.deps.clearTimer(this.endTimer);
    this.endTimer = null;
  }

  private end(announce: boolean): void {
    this.open = false;
    this.refused = false;
    this.waitingSince = null;
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
    const summary = this.latest;
    const pending = this.deps.pendingUploads();
    const result =
      announce && summary && pending === 0
        ? this.deps.texts.result(
            Math.max(0, summary.done - this.base.done),
            Math.max(0, summary.failed - this.base.failed),
          )
        : null;
    void this.deps
      .finish({ pending, ...(result ?? {}), route: summary?.source === "folder-sync" ? "folder-sync" : "transfers" })
      .catch((err) => this.deps.log?.("could not end the upload session", err));
  }
}
