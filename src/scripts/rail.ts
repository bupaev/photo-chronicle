import * as en from "@/i18n/en";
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
import { initRailTips } from "@/scripts/rail-tips";

/**
 * Navigation rail behaviour in the initial load: the collapse / expand button and the `[` key,
 * and the start of the rail's tooltips (rail-tips.ts). The rail also holds two quick controls: the
 * light/dark switch (it shows the look in force and a press sets the other one explicitly; System
 * stays in the settings) and the grid size, both over the same preferences as the settings dialog.
 */

function isCompact(): boolean {
  return getPreference("rail") === "compact";
}

function toggleRail(): void {
  setPreference("rail", isCompact() ? "full" : "compact");
}

/** The toggle's name and tooltip say what a press does. */
function sync(): void {
  const label = isCompact() ? en.nav.expandRail : en.nav.collapseRail;
  for (const button of document.querySelectorAll("[data-rail-toggle]")) {
    button.setAttribute("aria-label", label);
    button.setAttribute("data-rail-tip", label);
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

export function initRail(): void {
  const rail = document.querySelector<HTMLElement>(".rail");
  if (!rail) return;
  const dismissTip = initRailTips(rail, isCompact);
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

  subscribePreference("rail", () => {
    sync();
    dismissTip();
  });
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
