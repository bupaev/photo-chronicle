import { bindHistoryBack } from "@/scripts/history-back";
import { extendTrail, parseTrail, stepsBack, type Trail } from "@/lib/photo/trail";
import { TRAIL_KEY } from "@/lib/storage-keys";

/**
 * Back on the photo page: it goes through history when the visitor came from the page it leads
 * to (the timeline, the album, the story or the very results page), however many photos they
 * stepped through since, which restores the scroll position of that list. The trail of pages is
 * kept in the history entry's state and in `sessionStorage` (for the next page).
 */

function readTrail(): Trail | null {
  try {
    return parseTrail(JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? "null"));
  } catch {
    return null;
  }
}

/**
 * The trail of this photo page: restored from its history entry when the visitor comes back to
 * it, otherwise built from the referrer and the previous page's trail. Remembered in the
 * entry's state and in `sessionStorage` (for the next page).
 */
function currentTrail(referrer: string): Trail | null {
  const state: unknown = history.state;
  const stored =
    typeof state === "object" && state !== null && "pcTrail" in state
      ? parseTrail(state.pcTrail)
      : null;
  const trail =
    stored ?? extendTrail(referrer, location.href, readTrail(), location.origin);
  if (trail === null) return null;
  try {
    history.replaceState(
      { ...(typeof state === "object" ? state : null), pcTrail: trail },
      "",
    );
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail));
  } catch {
    // Storage or history state can be blocked; Back then falls back to the link.
  }
  return trail;
}

/** Adds the history entry just made for a step from the photo at `from` to the trail. */
export function extendHistoryTrail(from: string): void {
  currentTrail(from);
}

/** Takes up the trail of the entry the browser's Back or Forward led to: the next step extends that one. */
export function restoreHistoryTrail(): void {
  currentTrail(document.referrer);
}

/**
 * Back goes through history when the visitor came from the page it leads to (the timeline, the
 * album, the story or the very results page), however many photos they stepped through since:
 * that restores the scroll position of the list. The target and the trail are read at click time: the
 * context may have changed the one, and a step whose photo is still on its way has extended the other.
 */
export function setUpBack(): void {
  const back = document.querySelector<HTMLAnchorElement>("[data-back]");
  if (!back) return;
  currentTrail(document.referrer);
  bindHistoryBack(back, () =>
    stepsBack(currentTrail(document.referrer), back.href, location.origin),
  );
}
