import { initHotkeys } from "@/scripts/hotkeys";
import { initOverlays } from "@/scripts/overlays/init";
import { initPreferences } from "@/scripts/preferences";
import { initRail } from "@/scripts/rail";

/** The one entry of the shell, loaded on every page by the base layout. */

initPreferences();
initHotkeys();
initOverlays();
initRail();
