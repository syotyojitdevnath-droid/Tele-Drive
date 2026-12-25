/** An upload with no byte progress for this long is treated as stuck. */
export const UPLOAD_STALL_MS = 5 * 60 * 1000;

export function isUploadStalled(lastProgressAt: number, now: number, stallMs = UPLOAD_STALL_MS): boolean {
  return now - lastProgressAt >= stallMs;
}
