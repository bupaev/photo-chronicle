import { decodeContextFile, type ContextSequence } from "@/lib/photo/context-data";
import {
  backHref,
  backLabel,
  contextDataUrl,
  contextLabel,
  contextQuery,
  parseContext,
  sequenceView,
  type PhotoContext,
} from "@/lib/photo/context";
import {
  renderStripLists,
  STRIP_CAPACITY,
  STRIP_CAPACITY_MOBILE,
  stripStyle,
  stripWindow,
  warmTarget,
  type Strips,
} from "@/lib/photo/strip";
import { stepLabel } from "@/lib/photo/neighbours";
import { filterEntries } from "@/lib/search/match";
import { parseQuery } from "@/lib/search/query";
import { decodeRecords } from "@/lib/search/records";
import type { GridItem } from "@/lib/grid/item";
import { dataPaths } from "@/lib/data-paths";
import { fetchJson } from "@/scripts/fetch-json";
import { setWarmTargets } from "@/scripts/photo/warm";
import { photoHref } from "@/lib/photo/href";

/**
 * Photo page navigation in context. The page is static and only knows the timeline neighbours; when
 * the URL says `?in=album:…`, `story:…` or `search:…` this fetches the ordered photos of that
 * context and rewrites previous / next, the filmstrip pages, Back, the position label and the warmed
 * images. If the photo is not in the context or anything fails, the timeline stays.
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

function setLink(
  link: HTMLAnchorElement | null,
  item: GridItem | undefined,
  query: string,
  label: string,
) {
  if (!link) return;
  if (!item) {
    link.hidden = true;
    link.removeAttribute("href");
    return;
  }
  link.hidden = false;
  link.href = photoHref(item.id, query);
  link.setAttribute("aria-label", label);
}

function apply(
  context: PhotoContext,
  sequence: ContextSequence,
  id: string,
): boolean {
  const view = sequenceView(sequence.items, id);
  if (!view) return false;
  const query = contextQuery(context);

  setLink(
    document.querySelector<HTMLAnchorElement>("a[rel=prev]"),
    view.previous,
    query,
    stepLabel("previous", view.wrapsPrevious),
  );
  setLink(
    document.querySelector<HTMLAnchorElement>("a[rel=next]"),
    view.next,
    query,
    stepLabel("next", view.wrapsNext),
  );

  const strips: Strips = {
    desktop: stripWindow(sequence.items, view.index, STRIP_CAPACITY),
    mobile: stripWindow(sequence.items, view.index, STRIP_CAPACITY_MOBILE),
  };
  const strip = document.querySelector<HTMLElement>("[data-filmstrip]");
  if (strip) {
    strip.setAttribute("style", stripStyle(strips));
    strip.innerHTML = renderStripLists(strips, query);
  }

  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (back) {
    back.href = backHref(context);
    back.setAttribute("aria-label", backLabel(context, sequence.title));
  }
  const label = document.querySelector<HTMLElement>("[data-context-label]");
  if (label) label.textContent = contextLabel(context, sequence.title, view.position, view.total);

  setWarmTargets({
    previous: view.previous ? warmTarget(view.previous) : null,
    next: view.next ? warmTarget(view.next) : null,
  });
  for (const item of [view.previous, view.next]) {
    if (!item) continue;
    const prefetch = document.createElement("link");
    prefetch.rel = "prefetch";
    prefetch.href = photoHref(item.id, query);
    document.head.append(prefetch);
  }
  return true;
}

/** Applies the context of the URL; always lifts the "pending" state, success or not. */
export async function applyContext(): Promise<void> {
  // An unlisted section steps through its own photos only; it never reaches for public contexts.
  if (document.documentElement.hasAttribute("data-section")) return;
  const context = parseContext(location.search);
  if (context.kind === "timeline") return;
  const id = document.querySelector<HTMLElement>("[data-photo-id]")?.dataset["photoId"];
  try {
    const sequence = id ? await loadSequence(context) : null;
    if (id && sequence) apply(context, sequence, id);
  } catch {
    // The timeline neighbours stay, silently.
  } finally {
    document.documentElement.removeAttribute("data-context-pending");
  }
}
