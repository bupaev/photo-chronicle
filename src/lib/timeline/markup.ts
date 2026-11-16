import { formatMonth } from "@/lib/dates";
import { escapeHtml } from "@/lib/html";
import { renderGrid } from "@/lib/grid/markup";

/** One month: a heading (hidden when grouping is off) and its grid. */
export function renderMonth(key: string, itemsHtml: string): string {
  return (
    `<section class="tl-month" data-month="${escapeHtml(key)}">` +
    `<h2 class="tl-heading">${escapeHtml(formatMonth(key))}</h2>` +
    renderGrid(itemsHtml) +
    `</section>`
  );
}
