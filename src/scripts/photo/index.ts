import { setUpBack } from "@/scripts/photo/back";
import { applyContext } from "@/scripts/photo/context";
import { setUpGestures } from "@/scripts/photo/gestures";
import { setUpInfoClose } from "@/scripts/photo/info";
import { setUpInfoTransition } from "@/scripts/photo/info-transition";
import { setUpKeys } from "@/scripts/photo/keys";
import { setUpPhotoSizes } from "@/scripts/photo/sizes";
import { prepareNeighbours, setUpSteps } from "@/scripts/photo/step";
import { setUpVideo } from "@/scripts/photo/video";
import { setUpVideoSwipe } from "@/scripts/photo/video-swipe";
import { setUpWarming } from "@/scripts/photo/warm";
import { createZoom } from "@/scripts/photo/zoom";
import { setUpCopyLinks } from "@/scripts/copy-link";
import { describeTriggers } from "@/scripts/overlays/init";
import { onPageRestore } from "@/scripts/page-lifecycle";
import { bindPreferenceControls, bindPreferenceControlsIn } from "@/scripts/preferences/bind";

/**
 * The photo page's entry: wires the cohesive modules of `src/scripts/photo/`. The page works
 * without any of it: Back, the arrows and the filmstrip are plain links.
 *
 * One document shows many photos (`step.ts`). What belongs to the photo on screen is set up by
 * `arrive` and ends with its `visit`: a listener outside `.page` must take the signal.
 */

let visit = new AbortController();

async function followContext(signal: AbortSignal): Promise<void> {
  await applyContext(signal);
  if (!signal.aborted) prepareNeighbours();
}

function arrive(): void {
  visit = new AbortController();
  const { signal } = visit;
  setUpBack();
  setUpCopyLinks(signal);
  const player = setUpVideo(signal);
  const zoom = createZoom(signal);
  if (zoom) setUpGestures(zoom, signal);
  else if (player) setUpVideoSwipe(player.stage, player.figure, signal);
  setUpKeys(zoom, player, signal);
  setUpWarming();
  setUpPhotoSizes(signal);
  setUpInfoClose();
  void followContext(signal);
  // A context request cut short by leaving the page would leave the neighbours hidden: ask again.
  onPageRestore(() => {
    if (document.documentElement.hasAttribute("data-context-pending")) void followContext(signal);
  }, signal);
}

arrive();
setUpInfoTransition();
bindPreferenceControls();
setUpSteps(
  () => visit.abort(),
  (page) => {
    arrive();
    bindPreferenceControlsIn(page, visit.signal);
    describeTriggers(page);
  },
);
