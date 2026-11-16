import { overlayClosed } from "./host";
import type { OverlayId } from "./registry";

/**
 * The bookkeeping every overlay container shares. ui-sdk's `ui-dialog` and `ui-drawer` provide the
 * focus trap, Escape, the backdrop, the inert page and the return of focus; this tells the host
 * when the container closed by itself (`openchange` with `false`) and opens or closes it.
 */

export type DialogBinding = {
  show(): void;
  hide(): void;
};

export function bindDialog(
  element: HTMLElement,
  id: OverlayId,
  onClose?: () => void,
): DialogBinding {
  element.addEventListener("openchange", (event) => {
    if (!(event instanceof CustomEvent) || event.detail?.value !== false) return;
    onClose?.();
    overlayClosed(id);
  });
  return {
    show: () => Reflect.set(element, "open", true),
    hide: () => Reflect.set(element, "open", false),
  };
}
