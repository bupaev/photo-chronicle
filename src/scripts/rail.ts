import { en } from "@/i18n/en";
import { onShortcut } from "@/scripts/hotkeys";
import { THEME_ATTRIBUTE } from "@/lib/preferences-config";
import {
  getPreference,
  preferenceInstances,
  setPreference,
  setPreferenceFromText,
  setTheme,
  subscribePreference,
} from "@/scripts/preferences";

/**
 * Navigation rail behaviour in the initial load: the collapse / expand button and the `[` key,
 * and the tooltips of the compact rail. The tooltip module (`ui-tooltip`) is loaded when the
 * browser is idle (or on the first hover or keyboard focus in the rail, if that comes first); the
 * item tooltips are only enabled while the rail is compact (the labels are visible otherwise), the
 * toggle's tooltip always. The rail also holds two quick controls: the light/dark switch (it shows
 * the look in force and a press sets the other one explicitly; System stays in the settings) and
 * the grid size, both over the same preferences as the settings dialog.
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
    if (always && tip.querySelector("[data-rail-toggle]")) {
      const content = tip.querySelector("ui-tooltip-content");
      if (content && content.textContent?.trim() !== label) content.textContent = label;
    }
    tip.toggleAttribute("disabled", !always && !isCompact());
  }
}

/** The switch is on in the dark look, whatever the setting that led to it. */
function syncTheme(): void {
  const dark = document.documentElement.getAttribute(THEME_ATTRIBUTE) === "dark";
  for (const button of document.querySelectorAll("[data-rail-theme]")) {
    button.setAttribute("aria-checked", String(dark));
  }
}

function syncScale(): void {
  const scale = getPreference("gridScale");
  for (const button of document.querySelectorAll("[data-rail-scale]")) {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-rail-scale") === scale));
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
    if (event.target.closest("[data-rail-toggle]")) toggleRail();
    else if (event.target.closest("[data-rail-theme]")) {
      const dark = document.documentElement.getAttribute(THEME_ATTRIBUTE) === "dark";
      setTheme(dark ? "light" : "dark");
    } else {
      const scale = event.target.closest("[data-rail-scale]")?.getAttribute("data-rail-scale");
      if (scale) setPreferenceFromText("gridScale", scale);
    }
  });

  // Phones have the bottom bar: the preference would change nothing there.
  onShortcut("rail", toggleRail, { when: () => getComputedStyle(rail).display !== "none" });

  subscribePreference("rail", sync);
  subscribePreference("gridScale", syncScale);
  preferenceInstances().theme.subscribe(syncTheme);
  window.addEventListener("pageshow", () => {
    sync();
    syncTheme();
    syncScale();
  });
  sync();
  syncTheme();
  syncScale();
}
