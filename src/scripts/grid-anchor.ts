/**
 * The photo that keeps its place on screen while the grid changes its size: the one under the
 * pointer or between the fingers (`grid-gestures.ts`, `grid-pinch.ts`).
 */

/** The photo at a point, or the nearest one on screen when the point is in a gap. */
function itemAt(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(".tl-item");
  if (hit) return hit;
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const item of document.querySelectorAll<HTMLElement>(".tl-item")) {
    const rect = item.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) continue;
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Remembers which spot of which photo is at (x, y). The function it returns scrolls the page so
 * that the same spot, not just the photo's top edge, is at that height again.
 */
export function holdPhotoAt(x: number, y: number): () => void {
  const item = itemAt(x, y);
  if (!item) return () => undefined;
  const before = item.getBoundingClientRect();
  const share = before.height > 0 ? (y - before.top) / before.height : 0;
  return () => {
    const now = item.getBoundingClientRect();
    window.scrollBy(0, now.top + share * now.height - y);
  };
}
