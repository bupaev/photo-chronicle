import { initHotkeys } from "@/scripts/hotkeys";
import { initOverlays } from "@/scripts/overlays/init";
import { initPreferences } from "@/scripts/preferences";
import { initSignOut } from "@/scripts/sign-out";

/**
 * The entry of the shell, loaded on every page by the base layout: only what every page needs. The
 * rail is started by the layout that has one (`app-layout.astro`), the grid by the pages that have
 * one (`grid.ts`).
 */

initPreferences();
initHotkeys();
initOverlays();
initSignOut();
