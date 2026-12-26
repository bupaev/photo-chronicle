import { dataPaths } from "@/lib/data-paths";
import * as en from "@/i18n/en";
import { bindDialog } from "./bind-dialog";
import { bindCombobox, type Combobox } from "./combobox";
import { activeOverlay, closeOverlay, replaceOverlay } from "./host";
import { decodeCollections, type PaletteCollections } from "@/lib/palette/collections";
import {
  buildPalette,
  GROUP_LIMIT,
  paletteSummary,
  type PaletteCommand,
  type PaletteGroup,
  type PaletteGroupId,
  type PaletteItem,
  type PaletteSettings,
} from "@/lib/palette/items";
import { PREFERENCE_NAMES } from "@/lib/preferences-config";
import { renderGroups } from "@/lib/palette/markup";
import { addRecent, loadRecents, saveRecents, type Recent } from "@/lib/palette/recents";
import { queryChips, removeChip } from "@/lib/search/chips";
import { renderChips } from "@/lib/search/chip-markup";
import { EMPTY_QUERY, parseQuery, serializeQuery, type SearchQuery } from "@/lib/search/query";
import { decodeRecords, type SearchEntry } from "@/lib/search/records";
import { fetchJson } from "@/scripts/fetch-json";
import {
  getPreference,
  getThemeSetting,
  setPreferenceFromText,
  setTheme,
} from "@/scripts/preferences";

/**
 * The command palette: a dialog with a text field and a list, loaded the first time it is opened.
 * The list is rendered here (the pure builders in `lib/palette` decide what is in it); the roles,
 * the keys and the active row are `combobox.ts`.
 */

type Data = { entries: SearchEntry[]; collections: PaletteCollections };
type LoadState = "loading" | "ready" | "failed";

const binding = bindDialog("palette");
const dialog = binding?.element;
const input = dialog?.querySelector<HTMLInputElement>('[role="combobox"]') ?? null;
const list = dialog?.querySelector<HTMLElement>('[role="listbox"]') ?? null;
const message = dialog?.querySelector<HTMLElement>("[data-palette-message]") ?? null;
const chipList = dialog?.querySelector<HTMLElement>("[data-palette-chips]") ?? null;
const status = dialog?.querySelector<HTMLElement>("[data-palette-status]") ?? null;
const body = dialog?.querySelector<HTMLElement>(".palette-body") ?? null;

let combobox: Combobox | undefined;
let data: Data | undefined;
let loadState: LoadState = "loading";
let loadRequest: Promise<void> | undefined;
let query = "";
/** The search on the page when the palette opened, and that search with what was chosen since. */
let pageQuery: SearchQuery = EMPTY_QUERY;
let base: SearchQuery = EMPTY_QUERY;
let expanded = new Set<PaletteGroupId>();
let rows = new Map<string, PaletteItem>();

function isOpen(): boolean {
  return activeOverlay() === "palette";
}

function currentSettings(): PaletteSettings {
  return {
    theme: getThemeSetting(),
    preferences: Object.fromEntries(
      PREFERENCE_NAMES.map((name) => [name, getPreference(name)]),
    ),
  };
}

function groupsNow(): PaletteGroup[] {
  return buildPalette({
    entries: data?.entries ?? [],
    collections: data?.collections ?? { albums: [], stories: [] },
    query,
    base,
    changed: serializeQuery(base) !== serializeQuery(pageQuery),
    recents: loadRecents(safeStorage()),
    settings: currentSettings(),
    expanded,
  });
}

function safeStorage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

function showMessage(text: string, retry: boolean): void {
  if (!message) return;
  message.replaceChildren();
  message.hidden = text === "";
  if (text === "") return;
  message.append(text);
  if (!retry) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset["paletteRetry"] = "";
  button.textContent = en.palette.retry;
  message.append(document.createElement("br"), button);
}

/** Redraws the list; `keep` is the row to keep highlighted (the first row otherwise). */
function render(keep?: string): void {
  if (!list || !status) return;
  const groups = groupsNow();
  rows = new Map(
    groups.flatMap((group) => group.items.map((row) => [row.id, row] as const)),
  );
  list.innerHTML = renderGroups(groups);
  if (loadState === "loading") {
    showMessage(en.palette.loading, false);
    status.textContent = "";
  } else if (loadState === "failed") {
    showMessage(en.palette.failed, true);
    status.textContent = en.palette.failed;
  } else {
    showMessage(groups.length === 0 ? en.palette.empty : "", false);
    status.textContent = paletteSummary(groups);
  }
  const options = [...list.querySelectorAll<HTMLElement>('[role="option"]')];
  const kept = options.find((option) => option.dataset["value"] === keep);
  // A new list starts at its first row, scrolled to the top.
  if (!kept && body) body.scrollTop = 0;
  combobox?.activate(kept ?? options[0] ?? null);
}

/** Changes the search the palette refines; the text typed to find a tag has done its work. */
function refine(next: SearchQuery): void {
  base = next;
  query = "";
  expanded = new Set();
  if (input) input.value = "";
  renderChosen();
  render();
  input?.focus();
}

function renderChosen(): void {
  if (!chipList) return;
  const chips = queryChips(base);
  chipList.innerHTML = renderChips(chips);
  chipList.hidden = chips.length === 0;
}

function loadData(): Promise<void> {
  if (loadRequest) return loadRequest;
  loadState = "loading";
  render();
  loadRequest = Promise.all([
    fetchJson(dataPaths.search, decodeRecords),
    fetchJson(dataPaths.palette, decodeCollections),
  ])
    .then(([entries, collections]) => {
      data = { entries, collections };
      loadState = "ready";
    })
    .catch(() => {
      loadState = "failed";
    })
    .finally(() => {
      loadRequest = undefined;
      if (isOpen()) render();
    });
  return loadRequest;
}

function remember(recent: Recent | null): void {
  if (!recent) return;
  const storage = safeStorage();
  saveRecents(storage, addRecent(loadRecents(storage), recent));
}

function run(commandToRun: PaletteCommand, id: string): void {
  switch (commandToRun.type) {
    case "expand": {
      const before = groupsNow().find((group) => group.id === commandToRun.group);
      expanded = new Set([...expanded, commandToRun.group]);
      const next = groupsNow().find((group) => group.id === commandToRun.group);
      render(next?.items[Math.min(GROUP_LIMIT, (before?.items.length ?? 1) - 1)]?.id);
      return;
    }
    case "clear-recents":
      saveRecents(safeStorage(), []);
      render();
      return;
    case "add-tag":
      refine({ ...base, tags: [...base.tags, commandToRun.tag] });
      return;
    case "theme":
      setTheme(commandToRun.theme);
      break;
    case "preference":
      setPreferenceFromText(commandToRun.name, commandToRun.value);
      break;
    case "overlay":
      // The settings panel and the shortcuts dialog are overlays of their own: the palette
      // closes (focus goes back to where it came from) and the other opens in its place.
      replaceOverlay(commandToRun.id);
      return;
  }
  // The current-setting marker moves; the palette stays open so the change is visible.
  render(id);
}

const rowOf = (option: HTMLElement): PaletteItem | undefined =>
  rows.get(option.dataset["value"] ?? "");

function onClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const option = event.target.closest<HTMLElement>('[role="option"]');
  const row = option ? rowOf(option) : undefined;
  if (!row) return;
  if (row.command) {
    run(row.command, row.id);
    return;
  }
  remember(row.recent ?? null);
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0;
  if (!modified) closeOverlay();
}

/** Enter: as a click on the row, or its link in a new tab. */
function choose(option: HTMLElement, newTab: boolean): void {
  if (newTab && option instanceof HTMLAnchorElement) {
    remember(rowOf(option)?.recent ?? null);
    window.open(option.href, "_blank", "noopener");
    return;
  }
  option.click();
}

/** The sheet follows the visual viewport, so the on-screen keyboard does not cover the list. */
function followViewport(): void {
  const viewport = window.visualViewport;
  if (!viewport || !dialog) return;
  dialog.style.setProperty("--palette-height", `${viewport.height}px`);
  dialog.style.setProperty("--palette-top", `${viewport.offsetTop}px`);
}

/** Starts every opening from a clean state: no query, nothing expanded, the page's own search. */
function reset(): void {
  query = "";
  if (input) input.value = "";
  expanded = new Set();
  pageQuery = location.pathname.startsWith("/search")
    ? parseQuery(location.search)
    : EMPTY_QUERY;
  base = pageQuery;
  renderChosen();
  followViewport();
  render();
  if (!data) void loadData();
}

if (dialog && input && list) {
  combobox = bindCombobox(input, list, {
    query: (text) => {
      query = text;
      render();
    },
    choose,
  });
  list.addEventListener("click", onClick);
  chipList?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const key = event.target.closest<HTMLElement>("[data-chip]")?.dataset["chip"];
    if (key !== undefined) refine(removeChip(base, key));
  });
  // Backspace in the empty field takes back the last choice, as in any field with chips.
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Backspace" || event.isComposing || event.repeat || input.value !== "") return;
    const last = queryChips(base).at(-1);
    if (last) refine(removeChip(base, last.key));
  });
  message?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("[data-palette-retry]")) void loadData();
  });
  window.visualViewport?.addEventListener("resize", followViewport);
  window.visualViewport?.addEventListener("scroll", followViewport);
}

export function prepare(): Promise<boolean> {
  return Promise.resolve(combobox !== undefined);
}

export function show(): void {
  if (!binding) return;
  reset();
  binding.show();
}

export function close(): void {
  binding?.hide();
}
