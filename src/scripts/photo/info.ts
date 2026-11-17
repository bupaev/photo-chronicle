import { setPreference } from "@/scripts/preferences";

/**
 * The close button in the info panel: it closes the panel like the info toggle does (the same
 * preference) and hands the focus to that toggle, since the button disappears with the panel.
 */
export function setUpInfoClose(): void {
  const close = document.querySelector<HTMLButtonElement>("[data-info-close]");
  if (!close) return;
  close.addEventListener("click", () => {
    document
      .querySelector<HTMLElement>('[data-preference="infoPanel"]')
      ?.focus({ preventScroll: true });
    setPreference("infoPanel", "closed");
  });
}
