import { listStep, stepIndex } from "@/lib/listbox";
import { isApplePlatform } from "@/lib/shortcuts/platform";

/**
 * A text field with a list of options (the ARIA combobox pattern): the field keeps the focus and
 * the typing, and points at the active row with `aria-activedescendant`. The options are elements
 * with `role="option"` and an id, written by the caller; the active one is `aria-selected="true"`,
 * which the CSS styles too.
 */

type ComboboxHandlers = {
  /** The text changed, by typing or by Escape. */
  query(text: string): void;
  /** Enter on the active row; with Cmd or Ctrl it asks for a new tab. */
  choose(option: HTMLElement, newTab: boolean): void;
};

export type Combobox = {
  /** Makes a row active and scrolls it into view; none with null. */
  activate(option: HTMLElement | null): void;
};

export function bindCombobox(
  input: HTMLInputElement,
  list: HTMLElement,
  handlers: ComboboxHandlers,
): Combobox {
  const apple = isApplePlatform();
  const options = (): HTMLElement[] => [
    ...list.querySelectorAll<HTMLElement>('[role="option"]'),
  ];
  const current = (): HTMLElement | null =>
    list.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');

  function mark(option: HTMLElement | null): void {
    current()?.setAttribute("aria-selected", "false");
    option?.setAttribute("aria-selected", "true");
    // Removed first: after a redraw another row may have the same id, and a screen reader hears of
    // it only when the attribute changes.
    input.removeAttribute("aria-activedescendant");
    if (option) input.setAttribute("aria-activedescendant", option.id);
  }

  function activate(option: HTMLElement | null): void {
    mark(option);
    option?.scrollIntoView({ block: "nearest" });
  }

  /**
   * Home and End jump to the first and last row when the caret is already at that end of the
   * text (always, for an empty field); otherwise they move the caret as in any text field.
   */
  function edge(event: KeyboardEvent): HTMLElement | undefined {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return undefined;
    if (event.key === "Home" && input.selectionStart === 0 && input.selectionEnd === 0) {
      return options()[0];
    }
    if (event.key === "End" && input.selectionStart === input.value.length) {
      return options().at(-1);
    }
    return undefined;
  }

  function target(event: KeyboardEvent): HTMLElement | undefined {
    const step = listStep(event, apple);
    if (step === null) return edge(event);
    const rows = options();
    const active = current();
    return rows[stepIndex(rows.length, active ? rows.indexOf(active) : -1, step)];
  }

  input.addEventListener("keydown", (event) => {
    // While text is composed (IME) the keys choose a candidate.
    if (event.isComposing) return;
    if (event.key === "Escape") {
      // The first Escape clears the text; without text it is the dialog's and closes it.
      if (input.value === "") return;
      event.preventDefault();
      input.value = "";
      handlers.query("");
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const active = current();
      if (active) handlers.choose(active, event.metaKey || event.ctrlKey);
      return;
    }
    const row = target(event);
    if (!row) return;
    event.preventDefault();
    activate(row);
  });

  input.addEventListener("input", () => handlers.query(input.value));

  // A press on a row or a heading does not take the focus from the field.
  list.addEventListener("mousedown", (event) => event.preventDefault());

  // The pointer activates the row it moves onto. Not a finger, which scrolls past; and not a
  // pointer at rest that the list was scrolled or redrawn under (browsers report that as a move
  // to the same place), or it would take the row from the arrow keys.
  let last = "";
  list.addEventListener("pointermove", (event) => {
    const place = `${event.clientX},${event.clientY}`;
    if (event.pointerType === "touch" || place === last) return;
    last = place;
    if (!(event.target instanceof Element)) return;
    const row = event.target.closest<HTMLElement>('[role="option"]');
    if (row && row !== current()) mark(row);
  });

  return { activate };
}
