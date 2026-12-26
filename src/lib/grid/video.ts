import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { SPRITE_COLUMNS, SPRITE_ROWS } from "@/lib/media-spec";

/** What the grid-type views show of a video: the duration badge, the accessible name and the scrub sprite maths. */

/** `0:42`, `12:05`, and `1:02:03` from an hour on. Whole seconds; anything below one second reads `0:01`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(1, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  if (hours === 0) return `${minutes}:${rest}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
}

/** The link's accessible name of a video: its text plus "video" and the duration. */
export function videoName(name: string, seconds: number): string {
  return fill(en.video.name, { name, duration: formatDuration(seconds) });
}

/** The pill with the duration; hidden from assistive technology (the link's name carries it). */
export function renderBadge(seconds: number): string {
  return `<span class="video-badge" aria-hidden="true">${formatDuration(seconds)}</span>`;
}

const CELLS = SPRITE_COLUMNS * SPRITE_ROWS;

/** The sprite cell (0-8, reading order) under a pointer `offset` pixels into a tile `width` pixels wide. */
export function spriteCellAt(offset: number, width: number): number {
  if (!(width > 0) || !Number.isFinite(offset)) return 0;
  const share = Math.min(Math.max(offset / width, 0), 1);
  return Math.min(Math.floor(share * CELLS), CELLS - 1);
}

/**
 * `background-position` that shows one cell of a sprite drawn with `background-size: 300% 300%`
 * (percentages place a cell without knowing the pixel size).
 */
export function spriteBackgroundPosition(cell: number): string {
  const index = Math.min(Math.max(Math.trunc(cell), 0), CELLS - 1);
  const column = index % SPRITE_COLUMNS;
  const row = Math.floor(index / SPRITE_COLUMNS);
  const percent = (position: number, count: number): number =>
    count > 1 ? (position / (count - 1)) * 100 : 0;
  return `${percent(column, SPRITE_COLUMNS)}% ${percent(row, SPRITE_ROWS)}%`;
}

/** How much of the progress line a cell fills: the first cell a ninth, the last one all of it. */
export function spriteProgress(cell: number): number {
  const index = Math.min(Math.max(Math.trunc(cell), 0), CELLS - 1);
  return (index + 1) / CELLS;
}
