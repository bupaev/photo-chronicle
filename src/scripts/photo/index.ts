import { setUpBack } from "@/scripts/photo/back";
import { applyContext, setUpContext } from "@/scripts/photo/context";
import { setUpGestures } from "@/scripts/photo/gestures";
import { setUpInfoClose } from "@/scripts/photo/info";
import { setUpInfoTransition } from "@/scripts/photo/info-transition";
import { setUpKeys } from "@/scripts/photo/keys";
import { setUpPhotoSizes } from "@/scripts/photo/sizes";
import { setUpVideo } from "@/scripts/photo/video";
import { setUpVideoSwipe } from "@/scripts/photo/video-swipe";
import { setUpWarming } from "@/scripts/photo/warm";
import { createZoom } from "@/scripts/photo/zoom";
import { setUpCopyLinks } from "@/scripts/copy-link";
import { onPageRestore } from "@/scripts/page-lifecycle";
import { bindPreferenceControls } from "@/scripts/preferences/bind";

/**
 * The photo page's entry: wires the cohesive modules of `src/scripts/photo/`. The page works
 * without any of it: Back, the arrows and the filmstrip are plain links.
 */

setUpBack();
setUpCopyLinks();
const player = setUpVideo();
const zoom = createZoom();
if (zoom) setUpGestures(zoom);
else if (player) setUpVideoSwipe(player.stage, player.figure);
setUpKeys(zoom, player);
setUpWarming();
setUpPhotoSizes();
setUpInfoClose();
setUpInfoTransition();
bindPreferenceControls();
setUpContext();
// A context request cut short by leaving the page would leave the neighbours hidden: ask again.
onPageRestore(() => {
  if (document.documentElement.hasAttribute("data-context-pending")) void applyContext();
});
