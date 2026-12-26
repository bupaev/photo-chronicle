import {
  decodeContextFile,
  toContextFile,
  type ContextSequence,
} from "@/lib/photo/context-data";
import {
  contextDataUrl,
  contextQuery,
  parseContext,
  type PhotoContext,
} from "@/lib/photo/context";
import { contextView, showContextView } from "@/lib/photo/context-view";
import { filterEntries } from "@/lib/search/match";
import { parseQuery } from "@/lib/search/query";
import { decodeRecords } from "@/lib/search/records";
import { dataPaths } from "@/lib/data-paths";
import { CONTEXT_KEY } from "@/lib/storage-keys";
import { fetchJson } from "@/scripts/fetch-json";
import { setWarmTargets } from "@/scripts/photo/warm";
import { photoHref } from "@/lib/photo/href";

/**
 * Photo page navigation in context. The page is static and only knows the timeline neighbours; when
 * the URL says `?in=album:…`, `story:…`, `tag:…` or `search:…` this fetches the ordered photos of that
 * context and rewrites previous / next, the filmstrip pages, Back, the position label and the warmed
 * images. If the photo is not in the context or anything fails, the timeline stays.
 *
 * A step to another photo of the context leaves it the list and its finished view in `sessionStorage`.
 * An inline script shows that view before the first paint (`src/lib/photo/context-view.ts`); the list is
 * still fetched, and the page changes only if it is no longer the same.
 */

async function loadSequence(context: PhotoContext): Promise<ContextSequence | null> {
  if (context.kind === "search") {
    const entries = await fetchJson(dataPaths.search, decodeRecords);
    const matched = filterEntries(entries, parseQuery(context.query));
    return { title: "", items: matched.map((entry) => entry.item) };
  }
  const url = contextDataUrl(context);
  return url === null ? null : await fetchJson(url, decodeContextFile);
}

/** The list the previous photo page left for this one; the inline script has then shown its view. */
function leftForThisPage(): ContextSequence | null {
  try {
    const left: unknown = JSON.parse(sessionStorage.getItem(CONTEXT_KEY) ?? "null");
    if (typeof left !== "object" || left === null) return null;
    if (!("url" in left) || left.url !== location.pathname + location.search) return null;
    return "file" in left ? decodeContextFile(left.file) : null;
  } catch {
    return null;
  }
}

/** The list this page steps through, once known. */
let current: { context: PhotoContext; sequence: ContextSequence } | null = null;
/** The view on the page, to leave an unchanged one alone. */
let shown = "";

function show(
  context: PhotoContext,
  sequence: ContextSequence,
  id: string,
  inPlace: boolean,
): void {
  const result = contextView(context, sequence, id);
  if (!result) return;
  current = { context, sequence };
  const { view, warm, thumbs } = result;
  const key = JSON.stringify(view);
  if (key === shown) return;
  shown = key;
  if (!inPlace) showContextView(document, view);
  setWarmTargets(warm, thumbs);
  for (const link of [view.previous, view.next]) {
    if (!link) continue;
    const prefetch = document.createElement("link");
    prefetch.rel = "prefetch";
    prefetch.href = link.href;
    document.head.append(prefetch);
  }
}

/** Following a link to another photo of the context leaves that page the list and its view. */
function leaveForNextPage(event: MouseEvent): void {
  if (!current || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>("a[href^='/photo/']");
  if (!link) return;
  const { context, sequence } = current;
  const url = link.pathname + link.search;
  const query = contextQuery(context);
  const item = sequence.items.find((entry) => photoHref(entry.id, query) === url);
  const result = item && contextView(context, sequence, item.id);
  if (!result) return;
  try {
    const file = toContextFile(sequence.title, sequence.items);
    sessionStorage.setItem(CONTEXT_KEY, JSON.stringify({ url, view: result.view, file }));
  } catch {
    // Storage blocked or full: the next page waits for the list, as on a first visit.
  }
}

/** Applies the context of the URL; always lifts the "pending" state, success or not. */
export async function applyContext(): Promise<void> {
  // An unlisted section steps through its own photos only; it never reaches for public contexts.
  if (document.documentElement.hasAttribute("data-section")) return;
  const context = parseContext(location.search);
  if (context.kind === "timeline") return;
  const id = document.querySelector<HTMLElement>("[data-photo-id]")?.dataset["photoId"];
  if (id === undefined) return;
  const left = leftForThisPage();
  if (left) show(context, left, id, true);
  try {
    const sequence = await loadSequence(context);
    if (sequence) show(context, sequence, id, false);
  } catch {
    // What is shown stays, silently: the list left for this page, or the timeline neighbours.
  } finally {
    document.documentElement.removeAttribute("data-context-pending");
  }
}

export function setUpContext(): void {
  document.addEventListener("click", leaveForNextPage);
  void applyContext();
}
