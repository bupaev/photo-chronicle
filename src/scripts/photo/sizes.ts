import { photoSizes } from "@/lib/photo/sizes";
import { getPreference, subscribePreference } from "@/scripts/preferences";

/**
 * Photo page: `sizes` of the main image for the current info state. The static markup assumes the
 * panel is closed (the larger size), so a size only ever shrinks while the image is still loading;
 * once it is loaded, opening the panel keeps it rather than fetching a smaller file.
 */

function updatePhotoSizes(): void {
  const open = getPreference("infoPanel") === "open";
  const image = document.querySelector<HTMLImageElement>("img[data-photo-image]");
  for (const source of document.querySelectorAll<HTMLSourceElement>("source[data-photo-sizes]")) {
    const ratio = Number(source.dataset["photoSizes"]);
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    if (open && image?.complete) continue;
    source.sizes = photoSizes(ratio, open);
  }
}

export function setUpPhotoSizes(signal: AbortSignal): void {
  updatePhotoSizes();
  signal.addEventListener("abort", subscribePreference("infoPanel", updatePhotoSizes), {
    once: true,
  });
}
