import { en } from "@/i18n/en";

/** The copy-link button of the photo page and its status message. */

const STATUS_MS = 2500;

export function setUpCopy(): void {
  const button = document.querySelector<HTMLButtonElement>("[data-copy-link]");
  const status = document.querySelector<HTMLElement>("[data-copy-status]");
  if (!button || !status) return;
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

  button.addEventListener("click", () => {
    navigator.clipboard.writeText(url).then(
      () => announce(en.photo.linkCopied),
      () => announce(en.photo.copyFailed),
    );
  });
}
