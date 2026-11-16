/** Apple platforms use Cmd where other systems use Ctrl; the palette and the dialog agree. */
export function isApplePlatform(userAgent = navigator.userAgent): boolean {
  return /Mac|iPhone|iPad|iPod/.test(userAgent);
}
