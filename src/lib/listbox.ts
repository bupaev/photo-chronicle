/** The keys that move the active row of a list whose text field keeps the focus. */

/** Rows a Page Up or Page Down moves by. */
const PAGE = 10;

export type ListKey = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

/** How many rows a key moves by (negative is up), or null for a key that does not move. */
export function listStep(event: ListKey, apple: boolean): number | null {
  // The text field's own keys on macOS: Control N and P are down and up.
  const control =
    apple && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (control) return event.key === "n" ? 1 : event.key === "p" ? -1 : null;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  switch (event.key) {
    case "ArrowDown":
      return 1;
    case "ArrowUp":
      return -1;
    case "PageDown":
      return PAGE;
    case "PageUp":
      return -PAGE;
    default:
      return null;
  }
}

/**
 * The row a step leads to. One row at a time goes round the ends; a page stops at them. From no
 * row (-1) down is the first and up is the last. -1 when the list is empty.
 */
export function stepIndex(count: number, current: number, step: number): number {
  if (count === 0) return -1;
  if (current < 0) return step > 0 ? 0 : count - 1;
  const next = current + step;
  if (Math.abs(step) === 1) return (next + count) % count;
  return Math.min(count - 1, Math.max(0, next));
}
