import {
  backHref,
  backLabel,
  contextLabel,
  contextQuery,
  sequenceView,
  type PhotoContext,
} from "@/lib/photo/context";
import type { ContextSequence } from "@/lib/photo/context-data";
import type { GridItem } from "@/lib/grid/item";
import { photoHref } from "@/lib/photo/href";
import { stepLabel } from "@/lib/photo/neighbours";
import {
  renderStripLists,
  STRIP_CAPACITY,
  STRIP_CAPACITY_MOBILE,
  stripStyle,
  stripThumbnail,
  stripWindow,
  warmTarget,
  type Strips,
  type WarmTargets,
} from "@/lib/photo/strip";
import { CONTEXT_KEY } from "@/lib/storage-keys";

type StepLink = { href: string; label: string };

/** Everything on a photo page that depends on the context, ready to be put in place. */
type ContextView = {
  label: string;
  back: StepLink;
  previous: StepLink | null;
  next: StepLink | null;
  strip: { style: string; html: string };
};

function stripsAt(items: readonly GridItem[], index: number): Strips {
  return {
    desktop: stripWindow(items, index, STRIP_CAPACITY),
    mobile: stripWindow(items, index, STRIP_CAPACITY_MOBILE),
  };
}

/** Thumbnails of the filmstrip pages that the neighbours show: a step may turn the page. */
function neighbourThumbs(
  items: readonly GridItem[],
  neighbours: readonly (GridItem | undefined)[],
): string[] {
  const urls = neighbours.flatMap((item) => {
    if (!item) return [];
    const { desktop, mobile } = stripsAt(items, items.indexOf(item));
    return [...desktop, ...mobile].map((entry) => stripThumbnail(entry.item).url);
  });
  return [...new Set(urls)];
}

/** The view of the photo `id` in its context, and what to warm; null when it is not part of it. */
export function contextView(
  context: PhotoContext,
  sequence: ContextSequence,
  id: string,
): { view: ContextView; warm: WarmTargets; thumbs: string[] } | null {
  const place = sequenceView(sequence.items, id);
  if (!place) return null;
  const { previous, next, index } = place;
  const query = contextQuery(context);
  const strips = stripsAt(sequence.items, index);
  return {
    view: {
      label: contextLabel(context, sequence.title, place.position, place.total),
      back: { href: backHref(context), label: backLabel(context, sequence.title) },
      previous: previous
        ? {
            href: photoHref(previous.id, query),
            label: stepLabel("previous", place.wrapsPrevious),
          }
        : null,
      next: next
        ? { href: photoHref(next.id, query), label: stepLabel("next", place.wrapsNext) }
        : null,
      strip: { style: stripStyle(strips), html: renderStripLists(strips, query) },
    },
    warm: {
      previous: previous ? warmTarget(previous) : null,
      next: next ? warmTarget(next) : null,
    },
    thumbs: neighbourThumbs(sequence.items, [previous, next]),
  };
}

/**
 * Puts a view in place. Also the text of an inline script (below), so it must stay on its own: no
 * imports, no names from this module.
 */
export function showContextView(page: Document, view: ContextView): void {
  function setLink(selector: string, link: StepLink | null): void {
    const element = page.querySelector<HTMLAnchorElement>(selector);
    if (!element) return;
    element.hidden = link === null;
    if (link === null) {
      element.removeAttribute("href");
      return;
    }
    element.setAttribute("href", link.href);
    element.setAttribute("aria-label", link.label);
  }
  setLink("a[rel=prev]", view.previous);
  setLink("a[rel=next]", view.next);
  setLink("[data-back]", view.back);
  const label = page.querySelector("[data-context-label]");
  if (label) label.textContent = view.label;
  const strip = page.querySelector("[data-filmstrip]");
  if (strip) {
    strip.setAttribute("style", view.strip.style);
    strip.innerHTML = view.strip.html;
  }
  page.documentElement.removeAttribute("data-context-pending");
}

/**
 * Source of the inline script that shows the view the previous photo page left for this one
 * (`src/scripts/photo/context.ts`), before the first paint: stepping through an album does not blink.
 */
export function contextViewScript(): string {
  return `(function (show) {
  try {
    var left = JSON.parse(sessionStorage.getItem(${JSON.stringify(CONTEXT_KEY)}));
    if (left && left.url === location.pathname + location.search) show(document, left.view);
  } catch (error) {}
})(${showContextView.toString()});`;
}
