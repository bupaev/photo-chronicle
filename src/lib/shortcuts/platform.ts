/** Apple platforms use Cmd where other systems use Ctrl; the palette and the dialog agree. */
export type Platform = "apple" | "other";

export function isApplePlatform(userAgent = navigator.userAgent): boolean {
  return /Mac|iPhone|iPad|iPod/.test(userAgent);
}

export function currentPlatform(): Platform {
  return isApplePlatform() ? "apple" : "other";
}
