import { decodeContextFile, type ContextSequence } from "@/lib/photo/context-data";
import {
  contextDataUrl,
  contextQuery,
  parseContext,
  type PhotoContext,
} from "@/lib/photo/context";
import { contextView, type ContextView, type StepLink } from "@/lib/photo/context-view";
import { filterEntries } from "@/lib/search/match";
import { parseQuery } from "@/lib/search/query";
import { decodeRecords } from "@/lib/search/records";
import { dataPaths } from "@/lib/data-paths";
import { fetchJson } from "@/scripts/fetch-json";
import { setWarmTargets } from "@/scripts/photo/warm";

/**
 * Photo page navigation in context. The page is static and only knows the timeline neighbours; when
 * the URL says `?in=album:…`, `story:…`, `tag:…` or `search:…` this fetches the ordered photos of that
 * context and rewrites previous / next, the filmstrip pages, Back, the position label and the warmed
 * images. If the photo is not in the context or anything fails, the timeline stays.
 *
 * The list is fetched once: steps to its other photos (`step.ts`) get their view before they are shown.
 */

/** The list being stepped through, by the query string that names it. */
let known: { query: string; context: PhotoContext; sequence: ContextSequence } | null = null;

async function loadSequence(context: PhotoContext): Promise<ContextSequence | null> {
  if (context.kind === "search") {
    const entries = await fetchJson(dataPaths.search, decodeRecords);
    const matched = filterEntries(entries, parseQuery(context.query));
    return { title: "", items: matched.map((entry) => entry.item) };
  }
  const url = contextDataUrl(context);
  return url === null ? null : await fetchJson(url, decodeContextFile);
}

function setLink(link: HTMLAnchorElement | null, target: StepLink | null): void {
  if (!link) return;
  link.hidden = target === null;
  if (!target) {
    link.removeAttribute("href");
    return;
  }
  link.setAttribute("href", target.href);
  link.setAttribute("aria-label", target.label);
}

function show(page: Document, view: ContextView): void {
  setLink(page.querySelector("a[rel=prev]"), view.previous);
  setLink(page.querySelector("a[rel=next]"), view.next);
  setLink(page.querySelector("[data-back]"), view.back);
  const label = page.querySelector("[data-context-label]");
  if (label) label.textContent = view.label;
  const strip = page.querySelector("[data-filmstrip]");
  if (strip) {
    strip.setAttribute("style", view.strip.style);
    strip.innerHTML = view.strip.html;
  }
}

function viewOf(page: Document): ReturnType<typeof contextView> {
  const id = page.querySelector<HTMLElement>("[data-photo-id]")?.dataset["photoId"];
  return known && id !== undefined ? contextView(known.context, known.sequence, id) : null;
}

/** Nothing is left to wait for: the timeline, or a list that is already here. */
export function hasContext(search: string): boolean {
  const query = contextQuery(parseContext(search));
  return query === "" || query === known?.query;
}

/** Puts the context into a photo's page that is not shown yet, if its list is here. */
export function showContextIn(page: Document, search: string): void {
  if (known?.query !== contextQuery(parseContext(search))) return;
  const result = viewOf(page);
  if (result) show(page, result.view);
}

/** Applies the context of the URL to the photo on screen; always lifts the "pending" state. */
export async function applyContext(signal: AbortSignal): Promise<void> {
  // An unlisted section steps through its own photos only; it never reaches for public contexts.
  if (document.documentElement.hasAttribute("data-section")) return;
  const context = parseContext(location.search);
  if (context.kind === "timeline") return;
  const query = contextQuery(context);
  try {
    if (known?.query !== query) {
      const sequence = await loadSequence(context);
      if (signal.aborted) return;
      known = sequence && { query, context, sequence };
      showContextIn(document, location.search);
    }
    const result = viewOf(document);
    if (result) setWarmTargets(result.warm);
  } catch {
    // The timeline neighbours stay, silently.
  }
  if (!signal.aborted) document.documentElement.removeAttribute("data-context-pending");
}
