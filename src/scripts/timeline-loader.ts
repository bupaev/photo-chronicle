import { isGridScale, type GridScale } from "@/lib/preferences-config";
import { parseGapIndex } from "@/lib/timeline/gap";
import { groupByMonth } from "@/lib/timeline/grouping";
import { parseManifest } from "@/lib/timeline/manifest";
import { renderItem, renderMonth } from "@/lib/timeline/markup";
import type { TimelineItem } from "@/lib/timeline/item";
import { decodeYear } from "@/lib/timeline/tuples";
import { getPreference } from "@/scripts/preferences";

/**
 * Appends the rest of the timeline: when the sentinel comes within ~1500 px of the viewport it
 * takes the next batch, fetching the next `/data/timeline/<year>.json` when the current year is
 * used up. Items are rendered with the same markup function as the build.
 */

const BATCH_SIZE = 60;
const ROOT_MARGIN = "1500px 0px";

const root = document.getElementById("tl-root");
const sentinel = document.getElementById("tl-sentinel");
const manifestElement = document.getElementById("tl-manifest");

function currentScale(): GridScale {
  const scale = getPreference("gridScale");
  return isGridScale(scale) ? scale : "medium";
}

function append(container: HTMLElement, items: TimelineItem[]): void {
  const scale = currentScale();
  const gap = parseGapIndex(getPreference("gridGap"));
  for (const group of groupByMonth(items)) {
    const html = group.items.map((item) => renderItem(item, { scale, gap })).join("");
    const grid = container.querySelector(`.tl-month[data-month="${group.key}"] .tl-grid`);
    if (grid) grid.insertAdjacentHTML("beforeend", html);
    else container.insertAdjacentHTML("beforeend", renderMonth(group.key, html));
  }
}

function start(container: HTMLElement, end: HTMLElement, manifest: unknown): void {
  const years = parseManifest(manifest).map((entry) => entry.year);
  const rendered = new Set<string>(
    [...container.querySelectorAll<HTMLElement>(".tl-item")].map(
      (item) => item.dataset["id"] ?? "",
    ),
  );
  /** Decoded items of fetched years that are not on the page yet. */
  let pending: TimelineItem[] = [];
  let loading = false;

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    },
    { rootMargin: ROOT_MARGIN },
  );

  /** Fetches years until something new turns up; false when a request failed. */
  async function fill(): Promise<boolean> {
    while (pending.length === 0 && years.length > 0) {
      const year = years[0];
      try {
        const response = await fetch(`/data/timeline/${year}.json`);
        if (!response.ok) return false;
        pending = decodeYear(await response.json()).filter(
          (item) => !rendered.has(item.id),
        );
      } catch {
        return false;
      }
      years.shift();
    }
    return true;
  }

  async function loadMore(): Promise<void> {
    if (loading) return;
    loading = true;
    const ok = await fill();
    const batch = pending.splice(0, BATCH_SIZE);
    for (const item of batch) rendered.add(item.id);
    if (batch.length > 0) append(container, batch);
    loading = false;

    if (!ok) {
      // Quiet failure: try again when the visitor scrolls on.
      window.addEventListener("scroll", () => watch(), { once: true, passive: true });
      return;
    }
    if (pending.length === 0 && years.length === 0) {
      observer.disconnect();
      return;
    }
    watch();
  }

  /** Re-arms the observer; it reports the current state, so a sentinel still in range loads on. */
  function watch(): void {
    observer.unobserve(end);
    observer.observe(end);
  }

  watch();
}

if (root && sentinel && manifestElement) {
  try {
    start(root, sentinel, JSON.parse(manifestElement.textContent ?? "[]"));
  } catch {
    // A broken manifest leaves the server-rendered photos in place.
  }
}
