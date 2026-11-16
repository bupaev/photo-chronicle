import { en } from "@/i18n/en";
import { shortcutKey } from "@/lib/shortcuts/registry";
import { activeOverlay } from "@/scripts/overlays/host";
import { getPreference, PREFERENCE_EVENT, setPreference } from "@/scripts/preferences";

/**
 * Navigation rail behaviour in the initial load: the collapse / expand button and the `[` key,
 * and the tooltips of the compact rail. The tooltip module (`ui-tooltip`) is loaded when the
 * browser is idle (or on the first hover or keyboard focus in the rail, if that comes first); the
 * item tooltips are only enabled while the rail is compact (the labels are visible otherwise), the
 * toggle's tooltip always.
 */

const RAIL_KEY = shortcutKey("rail");
const rail = document.querySelector<HTMLElement>(".rail");

function isCompact(): boolean {
  return getPreference("rail") === "compact";
}

function toggleRail(): void {
  setPreference("rail", isCompact() ? "full" : "compact");
}

/** The toggle's name and tooltip say what a press does; the item tooltips follow the mode. */
function sync(): void {
  const label = isCompact() ? en.nav.expandRail : en.nav.collapseRail;
  for (const button of document.querySelectorAll("[data-rail-toggle]")) {
    button.setAttribute("aria-label", label);
  }
  for (const tip of document.querySelectorAll("ui-tooltip[data-rail-tip]")) {
    const always = tip.getAttribute("data-rail-tip") === "always";
    if (always) {
      const content = tip.querySelector("ui-tooltip-content");
      if (content && content.textContent?.trim() !== label) content.textContent = label;
    }
    tip.toggleAttribute("disabled", !always && !isCompact());
  }
}

let loading: Promise<unknown> | undefined;

function loadTooltips(): void {
  loading ??= import("@ui-sdk/web/tooltip").catch(() => undefined);
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("textarea, select") !== null)
    return true;
  return (
    target.closest("input:not([type=range], [type=checkbox], [type=radio])") !== null
  );
}

if (rail) {
  if ("requestIdleCallback" in window) requestIdleCallback(loadTooltips);
  else setTimeout(loadTooltips, 1000);
  rail.addEventListener("pointerover", loadTooltips, { once: true });
  rail.addEventListener("focusin", loadTooltips, { once: true });
  rail.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest("[data-rail-toggle]")) return;
    toggleRail();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== RAIL_KEY || event.defaultPrevented || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTextEntry(event.target) || activeOverlay() !== null) return;
    // Phones have the bottom bar: the preference would change nothing there.
    if (getComputedStyle(rail).display === "none") return;
    event.preventDefault();
    toggleRail();
  });

  document.addEventListener(PREFERENCE_EVENT, sync);
  window.addEventListener("pageshow", sync);
  sync();
}
