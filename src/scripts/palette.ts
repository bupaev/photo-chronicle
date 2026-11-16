import "@ui-sdk/web/dialog";
import "@ui-sdk/web/command";
import { en } from "@/i18n/en";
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
import { renderGroups } from "@/lib/palette/markup";
import { addRecent, loadRecents, saveRecents, type Recent } from "@/lib/palette/recents";
import { isGridScale } from "@/lib/preferences-config";
import { EMPTY_QUERY, parseQuery, type SearchQuery } from "@/lib/search/query";
import { decodeRecords, type SearchEntry } from "@/lib/search/records";
import {
  getPreference,
  getThemeSetting,
  setPreference,
  setTheme,
} from "@/scripts/preferences";

/**
 * The command palette: a `ui-dialog` around a `ui-command`, loaded the first time it is opened.
 * The list is rendered here (the pure builders in `lib/palette` decide what is in it) and the
 * ui-sdk parts provide the dialog, focus handling, combobox/listbox roles and keyboard model.
 */

type Data = { entries: SearchEntry[]; collections: PaletteCollections };
type LoadState = "loading" | "ready" | "failed";

const OPEN_ATTRIBUTE = "data-palette-open";

const dialog = document.querySelector<HTMLElement>("ui-dialog[data-palette]");
const command = dialog?.querySelector<HTMLElement>("ui-command") ?? null;
const input = dialog?.querySelector<HTMLInputElement>("ui-command-input input") ?? null;
const list = dialog?.querySelector<HTMLElement>("ui-command-list") ?? null;
const message = dialog?.querySelector<HTMLElement>("[data-palette-message]") ?? null;
const status = dialog?.querySelector<HTMLElement>("[data-palette-status]") ?? null;
const body = dialog?.querySelector<HTMLElement>(".palette-body") ?? null;
const content = dialog?.querySelector<HTMLElement>("ui-dialog-content") ?? null;

let data: Data | undefined;
let loadState: LoadState = "loading";
let loadRequest: Promise<void> | undefined;
let query = "";
let base: SearchQuery = EMPTY_QUERY;
let expanded = new Set<PaletteGroupId>();
let rows = new Map<string, PaletteItem>();

function isOpen(): boolean {
  return document.documentElement.hasAttribute(OPEN_ATTRIBUTE);
}

function setOpen(value: boolean): void {
  if (!dialog) return;
  if (!value) document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
  Reflect.set(dialog, "open", value);
}

function currentSettings(): PaletteSettings {
  const scale = getPreference("gridScale");
  return {
    theme: getThemeSetting(),
    gridScale: isGridScale(scale) ? scale : "medium",
    dateGrouping: getPreference("dateGrouping") === "off" ? "off" : "on",
    rail: getPreference("rail") === "compact" ? "compact" : "full",
  };
}

function groupsNow(): PaletteGroup[] {
  return buildPalette({
    entries: data?.entries ?? [],
    collections: data?.collections ?? { albums: [], stories: [] },
    query,
    base,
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
  if (keep !== undefined && rows.has(keep)) {
    highlight(keep);
    return;
  }
  // A new list starts at its first row, scrolled to the top.
  highlight(rows.keys().next().value);
  if (body) body.scrollTop = 0;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function loadData(): Promise<void> {
  if (loadRequest) return loadRequest;
  loadState = "loading";
  render();
  loadRequest = Promise.all([
    fetchJson("/data/search.json"),
    fetchJson("/data/palette.json"),
  ])
    .then(([search, collections]) => {
      data = {
        entries: decodeRecords(search),
        collections: decodeCollections(collections),
      };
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
    case "theme":
      setTheme(commandToRun.theme);
      break;
    case "grid-scale":
      setPreference("gridScale", commandToRun.scale);
      break;
    case "date-grouping":
      setPreference("dateGrouping", commandToRun.value);
      break;
    case "rail":
      setPreference("rail", commandToRun.value);
      break;
    case "settings":
      // The panel is a dialog of its own: the palette closes and the panel opens in its place.
      setOpen(false);
      requestAnimationFrame(() => {
        void import("./settings").then((panel) => panel.openSettings());
      });
      return;
    case "shortcuts":
      // Not a setting: the palette closes (focus goes back to where it came from) and the
      // shortcuts dialog opens in its place.
      setOpen(false);
      requestAnimationFrame(() => {
        void import("./shortcuts").then((dialog) => dialog.openShortcuts());
      });
      return;
  }
  // The current-setting marker moves; the palette stays open so the change is visible.
  render(id);
}

function onAction(event: Event): void {
  if (!(event instanceof CustomEvent)) return;
  const id: unknown = event.detail?.value;
  if (typeof id !== "string") return;
  const row = rows.get(id);
  if (row?.command) run(row.command, id);
}

function onClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest("[data-palette-retry]")) {
    void loadData();
    return;
  }
  const anchor = event.target.closest<HTMLAnchorElement>("a[data-palette-link]");
  if (!anchor) return;
  const id = anchor.closest("ui-command-item")?.getAttribute("value");
  remember((id !== undefined && id !== null ? rows.get(id)?.recent : null) ?? null);
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0;
  if (!modified) setOpen(false);
}

/** Calls a method of the command's controller (`element.api`). */
function callApi(method: "setValue" | "setQuery", value: string): void {
  const api: unknown = command ? Reflect.get(command, "api") : undefined;
  if (typeof api !== "object" || api === null) return;
  const fn: unknown = Reflect.get(api, method);
  if (typeof fn === "function") Reflect.apply(fn, api, [value]);
}

function highlight(id: string | null | undefined): void {
  if (!command || id === null || id === undefined) return;
  // Through the controller: setting the `value` property would freeze the arrow keys.
  callApi("setValue", id);
  requestAnimationFrame(() => {
    // The command keeps a still-visible highlight after its own query change; ours wins.
    callApi("setValue", id);
    list?.querySelector("[data-highlighted]")?.scrollIntoView({ block: "nearest" });
  });
}

/**
 * Home and End jump to the first and last row when the caret is already at that end of the
 * text (always, for an empty field); otherwise they move the caret as in any text field.
 */
function jump(event: KeyboardEvent): void {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !input) return;
  const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
  const atEnd = input.selectionStart === input.value.length;
  const toStart = event.key === "Home";
  if (toStart ? !atStart : !atEnd) return;
  const items = [...(list?.querySelectorAll("ui-command-item") ?? [])];
  const target = toStart ? items[0] : items.at(-1);
  event.preventDefault();
  highlight(target?.getAttribute("value"));
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Home" || event.key === "End") {
    jump(event);
    return;
  }
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
  const anchor = list?.querySelector<HTMLAnchorElement>("a[data-highlighted]");
  if (!anchor) return;
  event.preventDefault();
  event.stopPropagation();
  const id = anchor.closest("ui-command-item")?.getAttribute("value");
  remember((id !== undefined && id !== null ? rows.get(id)?.recent : null) ?? null);
  window.open(anchor.href, "_blank", "noopener");
}

/** The sheet follows the visual viewport, so the on-screen keyboard does not cover the list. */
function followViewport(): void {
  const viewport = window.visualViewport;
  if (!viewport || !content) return;
  content.style.setProperty("--palette-height", `${viewport.height}px`);
  content.style.setProperty("--palette-top", `${viewport.offsetTop}px`);
}

/** Starts every opening from a clean state: no query, nothing expanded, the page's own search. */
function prepare(): void {
  document.documentElement.setAttribute(OPEN_ATTRIBUTE, "");
  query = "";
  callApi("setQuery", "");
  if (input) input.value = "";
  expanded = new Set();
  base = location.pathname.startsWith("/search")
    ? parseQuery(location.search)
    : EMPTY_QUERY;
  followViewport();
  render();
  if (!data) void loadData();
}

/** Escape, the backdrop and choosing a row close the dialog; the page is live again. */
function onOpenChange(event: Event): void {
  if (!(event instanceof CustomEvent)) return;
  if (event.detail?.value === false)
    document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
}

if (dialog && command && input && list) {
  dialog.addEventListener("openchange", onOpenChange);
  command.addEventListener("action", onAction);
  list.addEventListener("click", onClick);
  message?.addEventListener("click", onClick);
  input.addEventListener("keydown", onKeydown, true);
  command.addEventListener("querychange", (event) => {
    if (!(event instanceof CustomEvent)) return;
    const value: unknown = event.detail?.value;
    if (typeof value !== "string") return;
    query = value;
    render();
  });
  window.visualViewport?.addEventListener("resize", followViewport);
  window.visualViewport?.addEventListener("scroll", followViewport);
}

export async function openPalette(): Promise<void> {
  if (!dialog) return;
  await customElements.whenDefined("ui-dialog");
  await customElements.whenDefined("ui-command");
  prepare();
  setOpen(true);
}

export async function togglePalette(): Promise<void> {
  if (isOpen()) setOpen(false);
  else await openPalette();
}
