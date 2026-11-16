import { isGridScale, type GridScale } from "@/lib/preferences-config";
import { filterEntries } from "@/lib/search/match";
import {
  EMPTY_QUERY,
  parseQuery,
  serializeQuery,
  type SearchQuery,
} from "@/lib/search/query";
import { decodeRecords, type SearchEntry } from "@/lib/search/records";
import { PAGE_SIZE, resultsSummary } from "@/lib/search/results";
import { en } from "@/i18n/en";
import { renderItem } from "@/lib/timeline/markup";
import { getPreference } from "@/scripts/preferences";

/**
 * The search page: the state lives in the URL (`?q=...&tags=a,b`), `/data/search.json` is
 * fetched once and filtered in the browser, results use the timeline's item markup.
 */

const DEBOUNCE_MS = 150;

const ui = document.getElementById("search-ui");
const form = document.getElementById("search-form");
const input = document.getElementById("search-input");
const tagGroup = document.getElementById("search-tags");
const status = document.getElementById("search-status");
const results = document.getElementById("search-results");
const more = document.getElementById("search-more");

function currentScale(): GridScale {
  const scale = getPreference("gridScale");
  return isGridScale(scale) ? scale : "medium";
}

function start(
  ui: HTMLElement,
  input: HTMLInputElement,
  status: HTMLElement,
  results: HTMLElement,
  more: HTMLElement,
): void {
  const chips = [
    ...(tagGroup?.querySelectorAll<HTMLButtonElement>("button[data-tag]") ?? []),
  ];
  let entries: SearchEntry[] | undefined;
  let query: SearchQuery = EMPTY_QUERY;
  let matched: SearchEntry[] = [];
  let shown = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function showChips(): void {
    for (const chip of chips) {
      chip.setAttribute(
        "aria-pressed",
        String(query.tags.includes(chip.dataset["tag"] ?? "")),
      );
    }
  }

  function renderBatch(): string {
    const scale = currentScale();
    const batch = matched.slice(shown, shown + PAGE_SIZE);
    shown += batch.length;
    return batch.map((entry) => renderItem(entry.item, { scale })).join("");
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

  function apply(next: SearchQuery, updateInput: boolean): void {
    query = next;
    if (updateInput) input.value = next.text;
    showChips();
    run();
  }

  function writeUrl(): void {
    const url = `${location.pathname}${serializeQuery(query)}${location.hash}`;
    history.replaceState(history.state, "", url);
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = { ...query, text: input.value };
      run();
      writeUrl();
    }, DEBOUNCE_MS);
  });

  form?.addEventListener("submit", (event) => event.preventDefault());

  for (const chip of chips) {
    chip.addEventListener("click", () => {
      const key = chip.dataset["tag"] ?? "";
      const tags = query.tags.includes(key)
        ? query.tags.filter((tag) => tag !== key)
        : [...query.tags, key];
      apply({ ...query, text: input.value, tags }, false);
      writeUrl();
    });
  }

  more.addEventListener("click", () => {
    results.querySelector(".tl-grid")?.insertAdjacentHTML("beforeend", renderBatch());
    summarise();
  });

  window.addEventListener("popstate", () => apply(parseQuery(location.search), true));

  query = parseQuery(location.search);
  input.value = query.text;
  showChips();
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

if (ui && input instanceof HTMLInputElement && status && results && more) {
  start(ui, input, status, results, more);
}
