import { initGridGestures } from "@/scripts/grid-gestures";
import { initGridScrub } from "@/scripts/grid-scrub";
import { initHotkeys } from "@/scripts/hotkeys";
import { initOverlays } from "@/scripts/overlays/init";
import { isGridPage } from "@/lib/shortcuts/registry";
import { pageKind } from "@/scripts/page-kind";
import { initPreferences } from "@/scripts/preferences";
import { initRail } from "@/scripts/rail";
import { initSignOut } from "@/scripts/sign-out";

/**
 * The one entry of the shell, loaded on every page by the base layout. What a page kind needs
 * is started here from the kind the page declared (`data-page`), so no page has to remember it.
 */

initPreferences();
initHotkeys();
initOverlays();
initRail();
initSignOut();
initGridScrub();
if (isGridPage(pageKind())) initGridGestures();
