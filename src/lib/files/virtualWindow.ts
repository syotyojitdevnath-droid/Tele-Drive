/** Row window for a large folder. Only the visible rows are mounted. */

export const VIRTUAL_OVERSCAN_ROWS = 4;
export const FILE_CARD_MIN_PX = 210;
export const FOLDER_CARD_MIN_PX = 220;
export const FILE_GRID_GAP_PX = 16;
export const FOLDER_GRID_GAP_PX = 12;

export function contentTop(node: HTMLElement, scroller: HTMLElement): number {
  return node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

/** Where row 0 starts when a spacer sits before the measured box. */
export function rowOrigin(anchorTop: number, spacerBefore: number): number {
  return anchorTop - Math.max(0, spacerBefore);
}

export function readGridBox(
  grid: HTMLElement | null,
  scroller: HTMLElement | null,
  fallbackHeight: number,
  fallbackGap: number,
): { rowHeight: number; gap: number; offsetTop: number } {
  if (!grid || !scroller) {
    return { rowHeight: fallbackHeight, gap: fallbackGap, offsetTop: 0 };
  }
  const style = getComputedStyle(grid);
  const rawGap = style.rowGap && style.rowGap !== "normal" ? style.rowGap : style.gap;
  const gap = Number.parseFloat(rawGap);
  const card = grid.querySelector<HTMLElement>(":scope > *");
  const rowHeight = card?.getBoundingClientRect().height || fallbackHeight;
  const before = grid.previousElementSibling as HTMLElement | null;
  const spacer = before?.getAttribute("aria-hidden") === "true" ? before.getBoundingClientRect().height : 0;
  return {
    rowHeight: rowHeight > 0 ? rowHeight : fallbackHeight,
    gap: Number.isFinite(gap) ? gap : fallbackGap,
    offsetTop: rowOrigin(contentTop(grid, scroller), spacer),
  };
}

export function readListBox(
  body: HTMLElement | null,
  scroller: HTMLElement | null,
  fallbackHeight: number,
): { rowHeight: number; offsetTop: number } {
  if (!body || !scroller) return { rowHeight: fallbackHeight, offsetTop: 0 };
  const row = body.querySelector<HTMLElement>(":scope > tr:not([aria-hidden='true'])");
  const rowHeight = row?.getBoundingClientRect().height || fallbackHeight;
  return {
    rowHeight: rowHeight > 0 ? rowHeight : fallbackHeight,
    offsetTop: contentTop(body, scroller),
  };
}

export function trackCount(grid: HTMLElement | null): number {
  if (!grid || typeof getComputedStyle !== "function") return 0;
  const tracks = getComputedStyle(grid).gridTemplateColumns.split(" ").filter((part) => part && part !== "none");
  return tracks.length;
}

export function gridColumnCount(containerWidth: number, minItemPx: number, gapPx: number): number {
  if (!containerWidth || containerWidth < 640) return 2;
  return Math.max(1, Math.floor((containerWidth + gapPx) / (minItemPx + gapPx)));
}

export function fileCardHeight(containerWidth: number): number {
  if (containerWidth >= 768) return 208;
  if (containerWidth >= 640) return 192;
  return 152;
}

export function folderCardHeight(containerWidth: number): number {
  return containerWidth >= 640 ? 48 : 44;
}

export function virtualRange(input: {
  itemCount: number;
  columns: number;
  rowHeight: number;
  gap: number;
  scrollTop: number;
  viewportHeight: number;
  offsetTop?: number;
  overscanRows?: number;
}): { start: number; end: number; paddingTop: number; paddingBottom: number; totalHeight: number } {
  const columns = Math.max(1, input.columns);
  const itemCount = Math.max(0, input.itemCount);
  const rows = Math.ceil(itemCount / columns);
  const gap = Math.max(0, input.gap);
  const rowHeight = Math.max(1, input.rowHeight);
  const stride = rowHeight + gap;
  const totalHeight = rows === 0 ? 0 : rows * rowHeight + (rows - 1) * gap;
  const offsetTop = input.offsetTop ?? 0;
  const overscan = input.overscanRows ?? VIRTUAL_OVERSCAN_ROWS;
  const localTop = input.scrollTop - offsetTop;
  const startRow = Math.max(0, Math.floor(localTop / stride) - overscan);
  const endRow = Math.min(
    rows,
    Math.max(startRow, Math.ceil((localTop + Math.max(0, input.viewportHeight)) / stride) + overscan),
  );
  const start = Math.min(itemCount, startRow * columns);
  const end = Math.min(itemCount, endRow * columns);
  const paddingTop = startRow === 0 ? 0 : startRow * stride;
  const visibleRows = Math.max(0, endRow - startRow);
  const content = visibleRows === 0 ? 0 : visibleRows * rowHeight + (visibleRows - 1) * gap;
  const paddingBottom = Math.max(0, totalHeight - paddingTop - content);
  return { start, end, paddingTop, paddingBottom, totalHeight };
}
