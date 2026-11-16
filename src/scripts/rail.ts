import { en } from "@/i18n/en";
import { onShortcut } from "@/scripts/hotkeys";
import { getPreference, PREFERENCE_EVENT, setPreference } from "@/scripts/preferences";

/**
 * Navigation rail behaviour in the initial load: the collapse / expand button and the `[` key,
 * and the tooltips of the compact rail. The tooltip module (`ui-tooltip`) is loaded when the
 * browser is idle (or on the first hover or keyboard focus in the rail, if that comes first); the
 * item tooltips are only enabled while the rail is compact (the labels are visible otherwise), the
 * toggle's tooltip always.
 */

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

export function initRail(): void {
  const rail = document.querySelector<HTMLElement>(".rail");
  if (!rail) return;
  if ("requestIdleCallback" in window) requestIdleCallback(loadTooltips);
  else setTimeout(loadTooltips, 1000);
  rail.addEventListener("pointerover", loadTooltips, { once: true });
  rail.addEventListener("focusin", loadTooltips, { once: true });
  rail.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (!event.target.closest("[data-rail-toggle]")) return;
    toggleRail();
  });

  // Phones have the bottom bar: the preference would change nothing there.
  onShortcut("rail", toggleRail, { when: () => getComputedStyle(rail).display !== "none" });

  document.addEventListener(PREFERENCE_EVENT, sync);
  window.addEventListener("pageshow", sync);
  sync();
}
