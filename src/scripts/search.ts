import { dataPaths } from "@/lib/data-paths";
import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { contextQuery, searchContext } from "@/lib/photo/context";
import { renderChips } from "@/lib/search/chip-markup";
import { queryChips, removeChip } from "@/lib/search/chips";
import { filterEntries } from "@/lib/search/match";
import {
  EMPTY_QUERY,
  isEmptyQuery,
  parseQuery,
  serializeQuery,
  type SearchQuery,
} from "@/lib/search/query";
import { decodeRecords, type SearchEntry } from "@/lib/search/records";
import { renderTagLinks } from "@/lib/search/tag-links";
import { PAGE_SIZE, resultsSummary } from "@/lib/search/results";
import { shortcutText as keysText } from "@/lib/shortcuts/markup";
import { isApplePlatform } from "@/lib/shortcuts/platform";
import { shortcutById } from "@/lib/shortcuts/registry";
import { renderItem } from "@/lib/grid/markup";
import { fetchJson } from "@/scripts/fetch-json";
import { setUpGrid } from "@/scripts/grid";
import { setUpTagLinks } from "@/scripts/tag-links";
import { gridSettings } from "@/scripts/grid-settings";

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
const related = document.getElementById("search-related");
const tagList = document.getElementById("search-tags");
const more = document.getElementById("search-more");

function shortcutText(): string {
  if (matchMedia("(hover: none)").matches) return en.search.promptTouch;
  return fill(en.search.prompt, {
    shortcut: keysText(shortcutById("search"), isApplePlatform()),
  });
}

function start(
  ui: HTMLElement,
  chipList: HTMLElement,
  clearAll: HTMLElement,
  prompt: HTMLElement,
  status: HTMLElement,
  related: HTMLElement,
  tagList: HTMLElement,
  results: HTMLElement,
  more: HTMLElement,
): void {
  let entries: SearchEntry[] | undefined;
  let query: SearchQuery = EMPTY_QUERY;
  let matched: SearchEntry[] = [];
  let shown = 0;

  function renderBar(): void {
    const chips = queryChips(query);
    chipList.innerHTML = renderChips(chips);
    clearAll.hidden = chips.length === 0;
    prompt.hidden = chips.length > 0;
    prompt.textContent = chips.length === 0 ? shortcutText() : "";
  }

  function renderBatch(): string {
    const settings = gridSettings();
    const batch = matched.slice(shown, shown + PAGE_SIZE);
    shown += batch.length;
    // Photos open in the context of this search (its results, in this order).
    const photoContext = contextQuery(searchContext(serializeQuery(query)));
    return batch
      .map((entry) => renderItem(entry.item, { ...settings, contextQuery: photoContext }))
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
    // Tags narrow a search that has started; without one the Tags page lists them all.
    tagList.innerHTML = isEmptyQuery(query) ? "" : renderTagLinks(matched, query);
    related.hidden = tagList.childElementCount === 0;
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

  // One more tag is a change of this search, not another page: the file is not fetched again.
  tagList.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    change(parseQuery(link.search));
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

  fetchJson(dataPaths.search, decodeRecords)
    .then((decoded) => {
      entries = decoded;
      run();
    })
    .catch(() => {
      status.textContent = en.search.failed;
    });
}

setUpGrid();
setUpTagLinks();
if (ui && chipList && clearAll && prompt && status && related && tagList && results && more) {
  start(ui, chipList, clearAll, prompt, status, related, tagList, results, more);
}
