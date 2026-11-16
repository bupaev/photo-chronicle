import "@/scripts/preferences";
import { initOverlayKeys } from "@/scripts/overlays/keys";
import { initOverlayTriggers } from "@/scripts/overlays/triggers";

/** The one entry of the shell, loaded on every page by the base layout. */

initOverlayTriggers();
initOverlayKeys();
