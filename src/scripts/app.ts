import { initHotkeys } from "@/scripts/hotkeys";
import { initOverlays } from "@/scripts/overlays/init";
import { initRail } from "@/scripts/rail";
import "@/scripts/preferences";

/** The one entry of the shell, loaded on every page by the base layout. */

initHotkeys();
initOverlays();
initRail();
