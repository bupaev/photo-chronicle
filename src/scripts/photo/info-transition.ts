import { wrapPreferenceChange } from "@/scripts/preferences";

/**
 * Showing and hiding the info panel is animated. On tablet and desktop a same-document view
 * transition morphs the photo box to the new stage size while the panel slides in or out (the
 * keyframes are in `styles/base.scss`); the elements are named only while it runs, so the names
 * never meet the cross-document thumbnail morph (`photo-hero`). On mobile the panel rises into
 * place with a CSS animation. Where view transitions do not exist, with reduced motion, or while
 * zoomed (the photo's transform must not be captured), the panel simply changes.
 *
 * The transition wraps the preference change, so the toggle, the `i` key and the close button all
 * animate. The image `sizes` follow the preference as before (`sizes.ts`), so nothing is fetched.
 */

const PHOTO_NAME = "photo-fit";
const PANEL_NAME = "info-panel";
const TABLET = "(min-width: 769px)";

function noop(): void {}

export function setUpInfoTransition(): void {
  wrapPreferenceChange("infoPanel", (apply) => {
    const root = document.documentElement;
    const figure = document.querySelector<HTMLElement>("figure.photo");
    const panel = document.querySelector<HTMLElement>("#info-panel");
    if (
      !figure ||
      !panel ||
      root.hasAttribute("data-zoomed") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      apply();
      return;
    }
    if (!matchMedia(TABLET).matches) {
      apply();
      if (root.getAttribute("data-info-panel") !== "open") return;
      panel.classList.add("is-entering");
      panel.addEventListener("animationend", () => panel.classList.remove("is-entering"), {
        once: true,
      });
      return;
    }
    if (typeof document.startViewTransition !== "function") {
      apply();
      return;
    }
    root.setAttribute("data-info-vt", "");
    figure.style.viewTransitionName = PHOTO_NAME;
    panel.style.viewTransitionName = PANEL_NAME;
    const transition = document.startViewTransition(apply);
    const clear = (): void => {
      root.removeAttribute("data-info-vt");
      figure.style.viewTransitionName = "";
      panel.style.viewTransitionName = "";
    };
    // A skipped transition (hidden tab, a newer one) rejects these; the change itself still happens.
    transition.ready.catch(noop);
    transition.updateCallbackDone.catch(noop);
    transition.finished.then(clear, clear);
  });
}
