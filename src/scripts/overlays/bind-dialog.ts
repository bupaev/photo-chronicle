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
  hide(): void;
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

  // `close` is fired in a later task: the host knows already when it asked for it, and may be
  // opening the same overlay again by then.
  let closedByHost = false;
  dialog.addEventListener("close", () => {
    if (!closedByHost) overlayClosed(id);
    closedByHost = false;
  });

  // Only a press that starts and ends on the backdrop closes: not text selected past the edge.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = isOnBackdrop(dialog, event);
  });
  dialog.addEventListener("click", (event) => {
    const onClose =
      event.target instanceof Element && event.target.closest("[data-dialog-close]") !== null;
    if (onClose || (pressedBackdrop && isOnBackdrop(dialog, event))) dialog.close();
  });

  return {
    element: dialog,
    show: () => {
      if (dialog.open) return;
      measureScrollbar();
      dialog.showModal();
      // The browser focuses the first control (the palette's input). A dialog that can take the
      // focus takes it instead: no control is highlighted and a screen reader starts at the title.
      if (dialog.hasAttribute("tabindex")) {
        dialog.focus({ preventScroll: true });
      }
    },
    hide: () => {
      if (!dialog.open) return;
      closedByHost = true;
      dialog.close();
    },
  };
}
