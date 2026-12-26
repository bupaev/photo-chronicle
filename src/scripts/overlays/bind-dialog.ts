import { overlayClosed } from "./host";
import type { OverlayId } from "./registry";

/**
 * The container of an overlay: the `<dialog data-dialog="<id>">` of the page, shown as a modal.
 * The browser provides the focus trap, Escape, the inert page and the return of focus; this adds
 * the close button (`data-dialog-close`), a press on the backdrop, and tells the host when the
 * dialog closed by itself. The scrim, the scroll lock and the motion are CSS (`styles/base.scss`,
 * `styles/overlay.scss`).
 */

type DialogBinding = {
  element: HTMLDialogElement;
  show(): void;
  /** For the host, which knows already. */
  hide(): void;
  /** For the visitor's own ways out. */
  dismiss(): void;
};

const root = document.documentElement;

/**
 * Where scrollbars take space, the locked page keeps that space (`scrollbar-gutter`), so nothing
 * moves; the panels use the width to stay under the middle of the window.
 */
function measureScrollbar(): void {
  const width = window.innerWidth - root.clientWidth;
  root.style.setProperty("--scrollbar-width", `${width}px`);
  root.style.setProperty("--scrollbar-gutter", width > 0 ? "stable" : "auto");
}

/** The backdrop belongs to the dialog element, so a press on it is one outside the dialog's box. */
function isOnBackdrop(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  if (event.target !== dialog) return false;
  const box = dialog.getBoundingClientRect();
  const inside =
    event.clientX >= box.left &&
    event.clientX <= box.right &&
    event.clientY >= box.top &&
    event.clientY <= box.bottom;
  return !inside;
}

export function bindDialog(id: OverlayId): DialogBinding | null {
  const dialog = document.querySelector<HTMLDialogElement>(`dialog[data-dialog="${id}"]`);
  if (!dialog) return null;

  let hostKnows = false;

  /** Tells the host at once: a key pressed right after may already open the next overlay. */
  function release(): void {
    hostKnows = true;
    overlayClosed(id);
  }

  function dismiss(): void {
    release();
    dialog?.close();
  }

  // Escape (or the back gesture): the browser closes the dialog right after this event.
  dialog.addEventListener("cancel", release);

  // Fired in a later task, when the same overlay may be opening again: the host is told here only
  // of a close it has not heard of (a browser may leave `cancel` out).
  dialog.addEventListener("close", () => {
    if (!hostKnows) overlayClosed(id);
    hostKnows = false;
    if (dialog.open) return;
    // With nothing to give the focus back to, WebKit leaves it in the hidden dialog, where the
    // palette's input would go on taking the page's keys.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && dialog.contains(focused)) focused.blur();
  });

  // Only a press that starts and ends on the backdrop closes: not text selected past the edge.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = isOnBackdrop(dialog, event);
  });
  dialog.addEventListener("click", (event) => {
    const onClose =
      event.target instanceof Element && event.target.closest("[data-dialog-close]") !== null;
    if (onClose || (pressedBackdrop && isOnBackdrop(dialog, event))) dismiss();
  });

  return {
    element: dialog,
    show: () => {
      if (dialog.open) return;
      measureScrollbar();
      dialog.showModal();
      // Not left to the browser: WebKit looks for a control before the dialog's styles are
      // updated, finds all of them hidden and focuses none. Without a control of its own to start
      // at, the dialog takes the focus: nothing is highlighted, a screen reader starts at the title.
      const first = dialog.querySelector<HTMLElement>("[data-dialog-focus]") ?? dialog;
      first.focus({ preventScroll: true });
    },
    hide: () => {
      if (!dialog.open) return;
      hostKnows = true;
      dialog.close();
    },
    dismiss,
  };
}
