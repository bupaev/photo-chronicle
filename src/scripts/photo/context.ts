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
  renderStripItems,
  STRIP_RADIUS,
  stripStyle,
  warmTarget,
  type StripEntry,
} from "@/lib/photo/strip";
import { filterEntries } from "@/lib/search/match";
import { parseQuery } from "@/lib/search/query";
import { decodeRecords } from "@/lib/search/records";
import type { TimelineItem } from "@/lib/timeline/item";
import { photoHref } from "@/lib/timeline/markup";
import { setWarmTargets } from "@/scripts/photo/warm";

/**
 * Photo page navigation in context. The page is static and only knows the timeline neighbours; when
 * the URL says `?in=album:…`, `story:…` or `search:…` this fetches the ordered photos of that
 * context and rewrites previous / next, the filmstrip, Back, the position label and the warmed
 * images. If the photo is not in the context or anything fails, the timeline stays.
 */

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function loadSequence(context: PhotoContext): Promise<ContextSequence | null> {
  if (context.kind === "search") {
    const entries = decodeRecords(await fetchJson("/data/search.json"));
    const matched = filterEntries(entries, parseQuery(context.query));
    return { title: "", items: matched.map((entry) => entry.item) };
  }
  const url = contextDataUrl(context);
  return url === null ? null : decodeContextFile(await fetchJson(url));
}

function setLink(link: HTMLAnchorElement | null, item: TimelineItem | undefined, query: string) {
  if (!link) return;
  if (!item) {
    link.hidden = true;
    link.removeAttribute("href");
    return;
  }
  link.hidden = false;
  link.href = photoHref(item.id, query);
}

function apply(
  context: PhotoContext,
  sequence: ContextSequence,
  id: string,
): boolean {
  const view = sequenceView(sequence.items, id, STRIP_RADIUS);
  if (!view) return false;
  const query = contextQuery(context);

  setLink(document.querySelector<HTMLAnchorElement>("a[rel=prev]"), view.previous, query);
  setLink(document.querySelector<HTMLAnchorElement>("a[rel=next]"), view.next, query);

  const entries: StripEntry[] = view.strip.map(({ photo, offset }) => ({
    item: photo,
    offset,
  }));
  const strip = document.querySelector<HTMLElement>("[data-filmstrip]");
  const list = strip?.querySelector("ul");
  if (strip && list) {
    strip.setAttribute("style", stripStyle(entries));
    list.innerHTML = renderStripItems(entries, query);
  }

  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (back) {
    back.href = backHref(context);
    back.setAttribute("aria-label", backLabel(context, sequence.title));
  }
  const label = document.querySelector<HTMLElement>("[data-context-label]");
  if (label) label.textContent = contextLabel(context, sequence.title, view.position, view.total);

  setWarmTargets(
    [view.previous, view.next].flatMap((item) => (item ? [warmTarget(item)] : [])),
  );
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
