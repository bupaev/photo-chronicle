import { svgIcon, type IconName } from "@/lib/icons";
import { thumbnailUrl } from "@/lib/media";
import type { PaletteGroup, PaletteItem } from "./items";
import { rowName } from "./items";
import { escapeHtml } from "@/lib/html";
import { renderBadge } from "@/lib/grid/video";

/** The palette's list markup. Like the timeline's, this is the only place that writes it. */

function icon(name: IconName): string {
  return svgIcon(name, 20, { class: "pal-icon" });
}

function lead(row: PaletteItem): string {
  if (row.thumb) {
    return (
      `<span class="pal-thumb" style="--bg:#${escapeHtml(row.thumb.color)}" aria-hidden="true">` +
      `<img src="${escapeHtml(thumbnailUrl(row.thumb))}" alt="" width="40" height="40" ` +
      `loading="lazy" decoding="async">${row.thumb.duration === undefined ? "" : renderBadge(row.thumb.duration)}</span>`
    );
  }
  return row.icon
    ? `<span class="pal-lead" aria-hidden="true">${icon(row.icon)}</span>`
    : "";
}

function body(row: PaletteItem): string {
  const detail =
    row.detail === "" ? "" : `<span class="pal-detail">${escapeHtml(row.detail)}</span>`;
  const count =
    row.count === null
      ? ""
      : `<span class="pal-count" aria-hidden="true">× ${row.count}</span>`;
  const hint =
    row.hint === ""
      ? ""
      : `<kbd class="pal-hint" aria-hidden="true">${escapeHtml(row.hint)}</kbd>`;
  return (
    `${lead(row)}<span class="pal-text"><span class="pal-label">${escapeHtml(row.label)}</span>` +
    `${detail}</span>${count}${hint}`
  );
}

/**
 * One option of the listbox: a link or, for a command, a plain element. `data-value` is the row's
 * id; the element's own id is its position, because a row id may hold spaces, which an id that
 * `aria-activedescendant` refers to must not. The focus stays in the text field, so a link is no
 * Tab stop.
 */
function renderRow(row: PaletteItem, index: number): string {
  const attributes =
    `class="pal-row" id="palette-option-${index}" role="option" aria-selected="false" ` +
    `data-value="${escapeHtml(row.id)}" aria-label="${escapeHtml(rowName(row))}"` +
    (row.current ? " data-current" : "");
  return row.href === null
    ? `<div ${attributes}>${body(row)}</div>`
    : `<a ${attributes} href="${escapeHtml(row.href)}" tabindex="-1">${body(row)}</a>`;
}

function renderGroup(group: PaletteGroup, first: number): string {
  const label = `palette-group-${group.id}`;
  return (
    `<div class="pal-group" role="group" aria-labelledby="${label}" data-group="${group.id}">` +
    `<div class="pal-group-label" id="${label}">${icon(group.icon)}<span>${escapeHtml(group.label)}</span></div>` +
    `${group.items.map((row, index) => renderRow(row, first + index)).join("")}</div>`
  );
}

export function renderGroups(groups: readonly PaletteGroup[]): string {
  let next = 0;
  return groups
    .map((group) => {
      const first = next;
      next += group.items.length;
      return renderGroup(group, first);
    })
    .join("");
}
