import { initGridGestures } from "@/scripts/grid-gestures";
import { initGridScrub } from "@/scripts/grid-scrub";
import { setUpGridSizes } from "@/scripts/grid-sizes";

/**
 * Everything a page with a justified grid needs besides its markup: the images' `sizes`, the grid
 * scale by gesture and key, and hover scrubbing of video tiles. Called by the scripts of those
 * pages (timeline, album, search results), so no other page loads it.
 */
export function setUpGrid(): void {
  setUpGridSizes();
  initGridGestures();
  initGridScrub();
}
