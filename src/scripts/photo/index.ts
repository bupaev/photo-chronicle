import { setUpBack } from "@/scripts/photo/back";
import { applyContext } from "@/scripts/photo/context";
import { setUpCopy } from "@/scripts/photo/copy-link";
import { setUpGestures } from "@/scripts/photo/gestures";
import { setUpKeys } from "@/scripts/photo/keys";
import { setUpPhotoSizes } from "@/scripts/photo/sizes";
import { setUpWarming } from "@/scripts/photo/warm";
import { createZoom } from "@/scripts/photo/zoom";
import { bindPreferenceControls } from "@/scripts/preferences/bind";

/**
 * The photo page's entry: wires the cohesive modules of `src/scripts/photo/`. The page works
 * without any of it: Back, the arrows and the filmstrip are plain links.
 */

setUpBack();
setUpCopy();
const zoom = createZoom();
if (zoom) setUpGestures(zoom);
setUpKeys(zoom);
setUpWarming();
setUpPhotoSizes();
bindPreferenceControls();
void applyContext();
