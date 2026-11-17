import { sizesFor } from "@/lib/grid/sizes";
import { gridSettings } from "@/scripts/grid-settings";
import { subscribePreference } from "@/scripts/preferences";

/**
 * Pages with a justified grid: the `sizes` of its images depend on the grid scale, the spacing and
 * the rail, so they are recomputed for the stored preferences and whenever one of them changes.
 * (The markup is built with the defaults.) Only grid pages load this.
 */

function updateImageSizes(): void {
  const { scale, gap, rail } = gridSettings();
  for (const image of document.querySelectorAll<HTMLImageElement>(".tl-item img")) {
    const ratio = Number(image.getAttribute("width")) / Number(image.getAttribute("height"));
    if (Number.isFinite(ratio) && ratio > 0) image.sizes = sizesFor(scale, ratio, gap, rail);
  }
}

export function setUpGridSizes(): void {
  updateImageSizes();
  subscribePreference("gridScale", updateImageSizes);
  subscribePreference("gridGap", updateImageSizes);
  subscribePreference("rail", updateImageSizes);
}
