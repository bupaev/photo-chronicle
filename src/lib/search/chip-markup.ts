import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { escapeHtml } from "@/lib/html";
import { svgIcon } from "@/lib/icons";
import type { Chip } from "./chips";

/** The removable chips of a search, for the results page and the palette (`styles/chips.scss`). */
export function renderChips(chips: readonly Chip[]): string {
  const close = svgIcon("close", 16, { class: "icon" });
  return chips
    .map(
      (chip) =>
        `<li><button class="chip" type="button" data-chip="${escapeHtml(chip.key)}" ` +
        `aria-label="${escapeHtml(fill(en.search.removeChip, { label: chip.label }))}">` +
        `<span class="chip-label">${escapeHtml(chip.label)}</span>${close}</button></li>`,
    )
    .join("");
}
