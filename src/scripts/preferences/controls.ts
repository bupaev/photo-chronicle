import { en } from "@/i18n/en";
import { fill } from "@/i18n/format";
import { gapBase, parseGapIndex } from "@/lib/grid/gap";
import { isPreferenceName, type PreferenceName } from "@/lib/preferences-config";
import { themeFromCookie } from "@/lib/theme";
import type { PreferenceStore } from "./store";
import type { Theme } from "./theme";

/**
 * Binds the controls in the markup to preferences with one attribute, `data-preference="<name>"`
 * (`theme` is the theme setting); what the control is decides how it binds: a segmented control
 * sets the value of its segment, a range input the position, a checkbox the "on" state of a
 * two-state preference, and a button toggles it.
 */

const SELECTOR = "[data-preference]";

/** Text for assistive technology that a range input needs besides its number. */
const RANGE_TEXT: Partial<Record<PreferenceName, (value: string) => string>> = {
  gridGap: (value) =>
    fill(en.controls.spacingValue, { value: String(gapBase(parseGapIndex(value))) }),
};

type Binding = { element: Element; name: PreferenceName | "theme" };

function bindings(): Binding[] {
  return [...document.querySelectorAll(SELECTOR)].flatMap<Binding>((element) => {
    const name = element.getAttribute("data-preference");
    if (name === "theme") return [{ element, name }];
    return isPreferenceName(name) ? [{ element, name }] : [];
  });
}

/**
 * The segmented controls upgrade only when the settings panel is first opened, so the chosen
 * segment is also their initial value (`default-value`), not only the current one (`value`).
 */
function setSegment(control: Element, value: string): void {
  if (control.getAttribute("default-value") !== value) {
    control.setAttribute("default-value", value);
  }
  if (control.getAttribute("value") !== value) control.setAttribute("value", value);
}

export function bindControls(store: PreferenceStore, theme: Theme): () => void {
  const found = bindings();

  const textOf = (name: Binding["name"]): string =>
    name === "theme" ? theme.get() : store.get(name);

  function sync(): void {
    for (const { element, name } of found) {
      if (element.localName === "ui-segmented-control") {
        setSegment(element, textOf(name));
      } else if (element instanceof HTMLInputElement && element.type === "range") {
        const value = textOf(name);
        if (element.value !== value) element.value = value;
        const text = name === "theme" ? undefined : RANGE_TEXT[name];
        if (text) element.setAttribute("aria-valuetext", text(value));
      } else if (element instanceof HTMLInputElement && name !== "theme") {
        element.checked = store.isOn(name);
      } else if (element instanceof HTMLButtonElement && name !== "theme") {
        element.setAttribute("aria-pressed", String(store.isOn(name)));
      }
    }
  }

  function choose(name: Binding["name"], text: string): void {
    if (name === "theme") theme.set(themeFromCookie(text));
    else store.setFromText(name, text);
  }

  for (const { element, name } of found) {
    if (element.localName === "ui-segmented-control") {
      element.addEventListener("valuechange", (event) => {
        if (!(event instanceof CustomEvent)) return;
        const value: unknown = event.detail?.value;
        if (typeof value === "string") choose(name, value);
      });
    } else if (element instanceof HTMLInputElement && element.type === "range") {
      // `input` fires while dragging, so the grid follows live.
      element.addEventListener("input", () => choose(name, element.value));
    } else if (element instanceof HTMLInputElement && name !== "theme") {
      element.addEventListener("change", () => store.setOn(name, element.checked));
    } else if (element instanceof HTMLButtonElement && name !== "theme") {
      element.addEventListener("click", () => store.setOn(name, !store.isOn(name)));
    }
  }

  const stops = [
    theme.subscribe(sync),
    ...new Set(found.flatMap(({ name }) => (name === "theme" ? [] : [name]))).values().map(
      (name) => store.subscribe(name, sync),
    ),
  ];
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) sync();
  });
  sync();
  return () => {
    for (const stop of stops) stop();
  };
}
