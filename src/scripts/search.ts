import { parseGapIndex } from "@/lib/grid/gap";
import { isGridScale, type GridScale } from "@/lib/preferences-config";
import { iconPaths } from "@/lib/icons";
import { en } from "@/i18n/en";
import { fill } from "@/i18n/format";
import { contextQuery, searchContext } from "@/lib/photo/context";
import { queryChips, removeChip } from "@/lib/search/chips";
import { filterEntries } from "@/lib/search/match";
import {
  EMPTY_QUERY,
  parseQuery,
  serializeQuery,
  type SearchQuery,
} from "@/lib/search/query";
import { decodeRecords, type SearchEntry } from "@/lib/search/records";
import { PAGE_SIZE, resultsSummary } from "@/lib/search/results";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { renderItem } from "@/lib/grid/markup";
import { getPreference } from "@/scripts/preferences";
import { escapeHtml } from "@/lib/html";

/**
 * The results page: the search lives in the URL (`?q=…&tags=…&year=…`), the palette changes it,
 * the fixed bar shows it as removable chips. `/data/search.json` is fetched once and filtered
 * in the browser; results use the timeline's item markup.
 */

const ui = document.getElementById("search-ui");
const chipList = document.getElementById("search-chips");
const clearAll = document.getElementById("search-clear");
const prompt = document.getElementById("search-prompt");
const status = document.getElementById("search-status");
const results = document.getElementById("search-results");
const more = document.getElementById("search-more");

function currentScale(): GridScale {
  const scale = getPreference("gridScale");
  return isGridScale(scale) ? scale : "medium";
}

const CLOSE_ICON =
  `<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" ` +
  `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ` +
  `aria-hidden="true" focusable="false">${iconPaths.close}</svg>`;

function shortcutText(): string {
  if (matchMedia("(hover: none)").matches) return en.search.promptTouch;
  return fill(en.search.prompt, {
    shortcut: isApplePlatform() ? en.search.shortcutApple : en.search.shortcutOther,
  });
}

function start(
  ui: HTMLElement,
  chipList: HTMLElement,
  clearAll: HTMLElement,
  prompt: HTMLElement,
  status: HTMLElement,
  results: HTMLElement,
  more: HTMLElement,
): void {
  let entries: SearchEntry[] | undefined;
  let query: SearchQuery = EMPTY_QUERY;
  let matched: SearchEntry[] = [];
  let shown = 0;

  function renderBar(): void {
    const chips = queryChips(query);
    chipList.innerHTML = chips
      .map(
        (chip) =>
          `<li><button class="chip" type="button" data-chip="${escapeHtml(chip.key)}" ` +
          `aria-label="${escapeHtml(fill(en.search.removeChip, { label: chip.label }))}">` +
          `<span class="chip-label">${escapeHtml(chip.label)}</span>${CLOSE_ICON}</button></li>`,
      )
      .join("");
    clearAll.hidden = chips.length === 0;
    prompt.hidden = chips.length > 0;
    prompt.textContent = chips.length === 0 ? shortcutText() : "";
  }

  function renderBatch(): string {
    const scale = currentScale();
    const gap = parseGapIndex(getPreference("gridGap"));
    const rail = getPreference("rail") === "compact" ? "compact" : "full";
    const batch = matched.slice(shown, shown + PAGE_SIZE);
    shown += batch.length;
    // Photos open in the context of this search (its results, in this order).
    const photoContext = contextQuery(searchContext(serializeQuery(query)));
    return batch
      .map((entry) => renderItem(entry.item, { scale, gap, rail, contextQuery: photoContext }))
      .join("");
  }

  function summarise(): void {
    status.textContent = resultsSummary(matched.length, shown);
    more.hidden = shown >= matched.length;
  }

  function run(): void {
    if (!entries) return;
    matched = filterEntries(entries, query);
    shown = 0;
    results.innerHTML = `<div class="tl-grid">${renderBatch()}</div>`;
    summarise();
  }

  function apply(next: SearchQuery): void {
    query = next;
    renderBar();
    run();
  }

  /** A change made on this page (a chip): it gets its own history entry. */
  function change(next: SearchQuery): void {
    const url = `${location.pathname}${serializeQuery(next)}${location.hash}`;
    history.pushState(history.state, "", url);
    apply(next);
  }

  chipList.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const key = event.target.closest<HTMLElement>("[data-chip]")?.dataset["chip"];
    if (key === undefined) return;
    change(removeChip(query, key));
    document.querySelector<HTMLElement>(".refine")?.focus();
  });

  clearAll.addEventListener("click", () => {
    change(EMPTY_QUERY);
    document.querySelector<HTMLElement>(".refine")?.focus();
  });

  more.addEventListener("click", () => {
    results.querySelector(".tl-grid")?.insertAdjacentHTML("beforeend", renderBatch());
    summarise();
  });

  window.addEventListener("popstate", () => apply(parseQuery(location.search)));

  query = parseQuery(location.search);
  renderBar();
  ui.hidden = false;

  fetch("/data/search.json")
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    })
    .then((data: unknown) => {
      entries = decodeRecords(data);
      run();
    })
    .catch(() => {
      status.textContent = en.search.failed;
    });
}

if (ui && chipList && clearAll && prompt && status && results && more) {
  start(ui, chipList, clearAll, prompt, status, results, more);
}
