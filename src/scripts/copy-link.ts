import * as en from "@/i18n/en";
import { onPageLeave } from "@/scripts/page-lifecycle";

/**
 * Copy-link buttons (the photo page's toolbar, album and story headings): every `[data-copy-link]`
 * copies the URL in its attribute and says so in the live region `[data-copy-status]` of its
 * `[data-copy]` group (the markup is `components/copy-link/copy-link.astro` or the toolbar's own).
 */

const STATUS_MS = 2500;

function setUpOne(button: HTMLButtonElement, signal: AbortSignal | undefined): void {
  const status = button.closest("[data-copy]")?.querySelector<HTMLElement>("[data-copy-status]");
  if (!status) return;
  const url = button.dataset["copyLink"] ?? location.href;
  let timer: number | undefined;

  function announce(message: string): void {
    if (!status) return;
    window.clearTimeout(timer);
    status.textContent = message;
    timer = window.setTimeout(() => {
      status.textContent = "";
    }, STATUS_MS);
  }

  onPageLeave(() => {
    window.clearTimeout(timer);
    status.textContent = "";
  }, signal);

  button.addEventListener("click", () => {
    navigator.clipboard.writeText(url).then(
      () => announce(en.copy.copied),
      () => announce(en.copy.failed),
    );
  });
}

export function setUpCopyLinks(signal?: AbortSignal): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy-link]")) {
    setUpOne(button, signal);
  }
}
