import type { GridScale } from "@/lib/preferences-config";
import {
  feedWheel,
  INITIAL_WHEEL,
  stepScale,
  type WheelState,
} from "@/lib/grid/scale-gesture";
import { holdPhotoAt } from "@/scripts/grid-anchor";
import { setUpPinch } from "@/scripts/grid-pinch";
import { onShortcut } from "@/scripts/hotkeys";
import { activeOverlay } from "@/scripts/overlays/host";
import { getPreference, setPreference } from "@/scripts/preferences";

/**
 * Grid scale by gesture on pages of the `grid` kind: Ctrl/Cmd + wheel (which is also how a
 * trackpad pinch arrives), a two-finger pinch on touch (`grid-pinch.ts`), and the keys 1, 2 and 3. Every change
 * goes through the preferences module, so the controls and the stored choice follow. The photo
 * under the pointer stays about where it was. Started by `setUpGrid()` (`grid.ts`).
 */

const GRID = ".tl-root";

function currentScale(): GridScale {
  return getPreference("gridScale");
}

/** Changes the scale and scrolls so that the photo under (x, y) keeps its place on screen. */
function changeScale(next: GridScale, x: number, y: number): void {
  if (next === currentScale()) return;
  const hold = holdPhotoAt(x, y);
  setPreference("gridScale", next);
  hold();
  // Images and content-visibility sections settle a frame later.
  requestAnimationFrame(hold);
}

function setUpWheel(): void {
  let state: WheelState = INITIAL_WHEEL;
  document.addEventListener(
    "wheel",
    (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (!(event.target instanceof Element) || !event.target.closest(GRID)) return;
      // Over the grid, page zoom is replaced by the grid scale.
      event.preventDefault();
      if (activeOverlay() !== null) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const result = feedWheel(state, event.deltaY * unit, event.timeStamp);
      state = result.state;
      if (result.step !== 0) {
        changeScale(stepScale(currentScale(), result.step), event.clientX, event.clientY);
      }
    },
    { passive: false },
  );
}

function setUpKeys(): void {
  // No pointer: keep what is in the middle of the screen where it is.
  const choose = (scale: GridScale) => (): void =>
    changeScale(scale, innerWidth / 2, innerHeight / 2);
  onShortcut("grid-small", choose("small"));
  onShortcut("grid-medium", choose("medium"));
  onShortcut("grid-large", choose("large"));
}

export function initGridGestures(): void {
  setUpWheel();
  setUpPinch(GRID);
  setUpKeys();
}
