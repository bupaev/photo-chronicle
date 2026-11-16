import { isGridScale, type GridScale } from "@/lib/preferences-config";
import { parseGapIndex } from "@/lib/grid/gap";
import { AT_PARAMETER, yearsToFetch } from "@/lib/timeline/locate";
import { groupByMonth } from "@/lib/timeline/grouping";
import { parseManifest } from "@/lib/timeline/manifest";
import { renderItem } from "@/lib/grid/markup";
import type { TimelineItem } from "@/lib/grid/item";
import { decodeYear } from "@/lib/grid/tuples";
import { getPreference } from "@/scripts/preferences";
import { renderMonth } from "@/lib/timeline/markup";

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
  const rail = getPreference("rail") === "compact" ? "compact" : "full";
  for (const group of groupByMonth(items)) {
    const html = group.items.map((item) => renderItem(item, { scale, gap, rail })).join("");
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

  /** Fetches the next year file into `pending`; false when the request failed. */
  async function fetchNextYear(): Promise<boolean> {
    const year = years[0];
    if (year === undefined) return false;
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
    return true;
  }

  /** Fetches years until something new turns up; false when a request failed. */
  async function fill(): Promise<boolean> {
    while (pending.length === 0 && years.length > 0) {
      if (!(await fetchNextYear())) return false;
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

  /**
   * Deep link (`/?at=<photoId>`): loads years until the photo is on the page. Everything before
   * it in time order is rendered too (the grid has to stay continuous); false when the photo is
   * not found, silently.
   */
  async function reveal(id: string): Promise<boolean> {
    if (rendered.has(id)) return true;
    const reachable = new Set(yearsToFetch(years, id));
    if (reachable.size === 0 && !pending.some((item) => item.id === id)) return false;
    for (;;) {
      const index = pending.findIndex((item) => item.id === id);
      if (index !== -1) {
        const batch = pending.splice(0, index + 1);
        for (const item of batch) rendered.add(item.id);
        append(container, batch);
        return true;
      }
      const batch = pending.splice(0);
      for (const item of batch) rendered.add(item.id);
      if (batch.length > 0) append(container, batch);
      const next = years[0];
      if (next === undefined || !reachable.has(next)) return false;
      if (!(await fetchNextYear())) return false;
    }
  }

  const at = takeAtParameter();
  if (at === null) {
    watch();
    return;
  }
  loading = true;
  void reveal(at)
    .then((found) => (found ? showPhoto(container, at) : undefined))
    .finally(() => {
      loading = false;
      watch();
    });
}

/** Reads `?at=` and removes it from the URL, so that a reload does not jump again. */
function takeAtParameter(): string | null {
  const url = new URL(location.href);
  const id = url.searchParams.get(AT_PARAMETER);
  if (id === null) return null;
  url.searchParams.delete(AT_PARAMETER);
  history.replaceState(history.state, "", url);
  return id === "" ? null : id;
}

const HIGHLIGHT_MS = 2000;
const MAX_CENTRE_FRAMES = 30;

/** Scrolls the photo to the vertical middle of the window, instantly, and outlines it for 2 s. */
function showPhoto(container: HTMLElement, id: string): void {
  const item = [...container.querySelectorAll<HTMLElement>(".tl-item")].find(
    (candidate) => candidate.dataset["id"] === id,
  );
  if (!item) return;
  const month = item.closest<HTMLElement>(".tl-month");
  // A skipped (off-screen) month has no layout yet: render it for the jump.
  if (month) month.style.contentVisibility = "visible";
  // After layout. Off-screen months are estimated until they are rendered, so rendering the ones
  // that come into view shifts the photo: re-centre every frame until it has stayed put.
  let settled = 0;
  let frames = 0;
  const centre = (): void => {
    const rect = item.getBoundingClientRect();
    if (Math.abs(rect.top - (innerHeight - rect.height) / 2) < 1) settled += 1;
    else {
      settled = 0;
      item.scrollIntoView({ block: "center", behavior: "instant" });
    }
    frames += 1;
    if (settled < 3 && frames < MAX_CENTRE_FRAMES) {
      requestAnimationFrame(centre);
      return;
    }
    if (month) month.style.removeProperty("content-visibility");
  };
  requestAnimationFrame(() => {
    centre();
    item.classList.add("is-found");
    setTimeout(() => item.classList.remove("is-found"), HIGHLIGHT_MS);
  });
}

if (root && sentinel && manifestElement) {
  try {
    start(root, sentinel, JSON.parse(manifestElement.textContent ?? "[]"));
  } catch {
    // A broken manifest leaves the server-rendered photos in place.
  }
}
