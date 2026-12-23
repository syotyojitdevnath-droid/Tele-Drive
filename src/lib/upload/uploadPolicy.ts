/**
 * What to do when an upload fails. Nobody watches a background upload, so it retries by itself where
 * that can help, and stops with a clear error where it cannot.
 */
import { isHardError, isTransientError, parseFloodWaitSeconds } from "../telegram/rateLimit";

export type FailureAction =
  /** Continue as soon as there is a network. This does not count as an attempt. */
  | { kind: "wait-for-network" }
  | { kind: "retry"; delayMs: number }
  | { kind: "fail" };

const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000, 600_000];

/** The picked file is gone or may not be read any more, so another attempt cannot succeed. */
const SOURCE_LOST = /open\(|metadata\(|No such file|Permission den|SecurityException|FileNotFound|Failed to open content URI|out of bounds/i;

export function isSourceLost(error: unknown): boolean {
  return SOURCE_LOST.test(error instanceof Error ? error.message : String(error));
}

export function decideAfterFailure(
  error: unknown,
  state: { online: boolean; retries: number },
): FailureAction {
  if (isSourceLost(error) || isHardError(error)) return { kind: "fail" };
  if (!state.online) return { kind: "wait-for-network" };
  if (!isTransientError(error) || state.retries >= RETRY_DELAYS_MS.length) return { kind: "fail" };
  const backoff = RETRY_DELAYS_MS[state.retries];
  const flood = parseFloodWaitSeconds(error);
  return { kind: "retry", delayMs: flood === null ? backoff : Math.max(backoff, flood * 1000) };
}
