import { swipeAxis } from "@/lib/photo/swipe";
import { activeOverlay } from "@/scripts/overlays/host";
import { onPageLeave, onPageRestore } from "@/scripts/page-lifecycle";
import { createSwipe } from "@/scripts/photo/swipe";

/**
 * Swipe navigation on a video's page, which has no zoom (so no `gestures.ts`): a touch that moves
 * sideways drags the poster or the player to the previous or next photo.
 *
 * The browser's own player must keep its touches: nothing is captured until the movement is
 * clearly horizontal (a tap on the picture still plays or pauses), and a touch that starts on the
 * control bar (seeking, volume) is never a swipe.
 */

/** The bottom strip of the player that holds the native controls, in CSS pixels. */
const CONTROLS_STRIP = 64;

type Tracked = { id: number; startX: number; startY: number; swiping: boolean };

export function setUpVideoSwipe(
  stage: HTMLElement,
  figure: HTMLElement,
  signal: AbortSignal,
): void {
  const swipe = createSwipe(stage, figure);
  let tracked: Tracked | undefined;

  const onControls = (event: PointerEvent): boolean => {
    if (!(event.target instanceof HTMLVideoElement)) return false;
    return event.clientY > event.target.getBoundingClientRect().bottom - CONTROLS_STRIP;
  };

  stage.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") return;
    if (activeOverlay() !== null) return;
    if (!(event.target instanceof Node) || !figure.contains(event.target)) return;
    if (tracked !== undefined || onControls(event)) {
      // A second finger or the control bar: this touch is not ours.
      if (tracked?.swiping) swipe.snap();
      tracked = undefined;
      return;
    }
    tracked = { id: event.pointerId, startX: event.clientX, startY: event.clientY, swiping: false };
    swipe.begin(event.clientX, event.timeStamp);
  });

  stage.addEventListener("pointermove", (event) => {
    if (tracked === undefined || tracked.id !== event.pointerId) return;
    const dx = event.clientX - tracked.startX;
    const dy = event.clientY - tracked.startY;
    if (!tracked.swiping) {
      const axis = swipeAxis(dx, dy);
      if (axis === "y") {
        tracked = undefined;
        return;
      }
      if (axis !== "x") return;
      tracked.swiping = true;
      stage.setPointerCapture(event.pointerId);
    }
    swipe.follow(dx, event.clientX, event.timeStamp);
  });

  function end(event: PointerEvent, cancelled: boolean): void {
    if (tracked === undefined || tracked.id !== event.pointerId) return;
    const swiping = tracked.swiping;
    tracked = undefined;
    if (!swiping) return;
    if (cancelled) swipe.cancel();
    else swipe.finish();
  }

  stage.addEventListener("pointerup", (event) => end(event, false));
  stage.addEventListener("pointercancel", (event) => end(event, true));

  function rest(): void {
    tracked = undefined;
    swipe.rest();
  }
  onPageLeave(rest, signal);
  onPageRestore(rest, signal);
  signal.addEventListener("abort", rest, { once: true });
}
