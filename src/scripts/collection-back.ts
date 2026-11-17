import { listStepsBack } from "@/lib/collection/back";
import { onShortcut } from "@/scripts/hotkeys";
import { bindHistoryBack } from "@/scripts/history-back";

/**
 * The back link of an album or a story (`components/back-link/back-link.astro`) and Esc, which
 * does the same: back through history when the visitor came from the list, else to the list.
 */
export function setUpCollectionBack(): void {
  const link = document.querySelector<HTMLAnchorElement>("[data-back-link]");
  if (!link) return;
  bindHistoryBack(link, () => listStepsBack(document.referrer, link.href, location.origin));
  // The link may be faded out (a story's heading is): a script click still follows it.
  onShortcut("list", () => link.click());
}
