import {
  backHref,
  backLabel,
  contextLabel,
  contextQuery,
  sequenceView,
  type PhotoContext,
} from "@/lib/photo/context";
import type { ContextSequence } from "@/lib/photo/context-data";
import { photoHref } from "@/lib/photo/href";
import { stepLabel } from "@/lib/photo/neighbours";
import {
  renderStripLists,
  STRIP_CAPACITY,
  STRIP_CAPACITY_MOBILE,
  stripStyle,
  stripWindow,
  warmTarget,
  type Strips,
  type WarmTargets,
} from "@/lib/photo/strip";

export type StepLink = { href: string; label: string };

/** Everything on a photo page that depends on the context, ready to be put in place. */
export type ContextView = {
  label: string;
  back: StepLink;
  previous: StepLink | null;
  next: StepLink | null;
  strip: { style: string; html: string };
};

/** The view of the photo `id` in its context, and the neighbours to warm; null when it is not part of it. */
export function contextView(
  context: PhotoContext,
  sequence: ContextSequence,
  id: string,
): { view: ContextView; warm: WarmTargets } | null {
  const place = sequenceView(sequence.items, id);
  if (!place) return null;
  const { previous, next, index } = place;
  const query = contextQuery(context);
  const strips: Strips = {
    desktop: stripWindow(sequence.items, index, STRIP_CAPACITY),
    mobile: stripWindow(sequence.items, index, STRIP_CAPACITY_MOBILE),
  };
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
  };
}
