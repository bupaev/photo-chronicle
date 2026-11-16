import { iconPaths, type IconName } from "@/components/icon/icon-paths";
import { mediaBase, mediaUrl, timelineVariants, variantPath } from "@/lib/media";
import { escapeHtml } from "@/lib/timeline/markup";
import type { PaletteGroup, PaletteItem } from "./items";
import { rowName } from "./items";

/** The palette's list markup. Like the timeline's, this is the only place that writes it. */

function icon(name: IconName): string {
  return (
    `<svg class="pal-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths[name]}</svg>`
  );
}

/** The smallest timeline variant of a photo, as a URL. */
export function thumbUrl(
  item: NonNullable<PaletteItem["thumb"]>,
  base = mediaBase(),
): string {
  const smallest = timelineVariants(item.width, item.height)[0];
  const edge = smallest?.longEdge ?? 400;
  return mediaUrl(variantPath(item.takenAt.slice(0, 4), item.id, edge, item.hash8), base);
}

function lead(row: PaletteItem): string {
  if (row.thumb) {
    return (
      `<span class="pal-thumb" style="--bg:#${escapeHtml(row.thumb.color)}" aria-hidden="true">` +
      `<img src="${escapeHtml(thumbUrl(row.thumb))}" alt="" width="40" height="40" ` +
      `loading="lazy" decoding="async"></span>`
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

/** One row: a link row wraps an anchor (`as-child`), a command row is a plain item. */
export function renderRow(row: PaletteItem): string {
  const attributes =
    `value="${escapeHtml(row.id)}" label="${escapeHtml(row.label)}"` +
    (row.current ? " data-current" : "");
  // The option is the anchor of a link row and the item of a command row; it carries the name.
  const name = `aria-label="${escapeHtml(rowName(row))}"`;
  if (row.href !== null) {
    return (
      `<ui-command-item ${attributes} as-child>` +
      `<a class="pal-row" href="${escapeHtml(row.href)}" ${name} data-palette-link>${body(row)}</a>` +
      `</ui-command-item>`
    );
  }
  return `<ui-command-item ${attributes} ${name}><span class="pal-row">${body(row)}</span></ui-command-item>`;
}

export function renderGroup(group: PaletteGroup): string {
  return (
    `<ui-command-group data-group="${group.id}">` +
    `<ui-command-group-label>${icon(group.icon)}<span>${escapeHtml(group.label)}</span>` +
    `</ui-command-group-label>${group.items.map(renderRow).join("")}</ui-command-group>`
  );
}

export function renderGroups(groups: readonly PaletteGroup[]): string {
  return groups.map(renderGroup).join("");
}
