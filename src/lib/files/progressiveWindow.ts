/** DOM window for large folders. Not an API page size and not a total. */
export const INITIAL_RENDER_LIMIT = 72;
export const SCROLL_BATCH_SIZE = 72;
export const SCROLL_TRIGGER_LOOKAHEAD_PX = 650;

export function gridHasMore(
  renderLimit: number,
  folders: number,
  regularFiles: number,
): boolean {
  return renderLimit < folders || renderLimit < regularFiles;
}

export function listHasMore(renderLimit: number, displayFiles: number): boolean {
  return renderLimit < displayFiles;
}

export function nextRenderLimit(
  current: number,
  total: number,
  batch = SCROLL_BATCH_SIZE,
): number {
  if (total <= current) return current;
  return Math.min(current + batch, total);
}

/** Steps of `batch` required to reveal `total` items starting from `initial`. */
export function batchesToReveal(
  total: number,
  initial = INITIAL_RENDER_LIMIT,
  batch = SCROLL_BATCH_SIZE,
): number {
  if (total <= initial) return 0;
  return Math.ceil((total - initial) / batch);
}

export function shouldExpandForScroll(input: {
  renderLimit: number;
  total: number;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  lookaheadPx?: number;
}): boolean {
  if (input.renderLimit >= input.total) return false;
  const lookahead = input.lookaheadPx ?? SCROLL_TRIGGER_LOOKAHEAD_PX;
  return input.scrollTop + input.clientHeight >= input.scrollHeight - lookahead;
}
