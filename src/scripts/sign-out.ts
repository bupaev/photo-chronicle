import { CONTEXT_KEY, RECENTS_KEY, TRAIL_KEY } from "@/lib/storage-keys";

/**
 * Signing out forgets what the browser kept about a signed-in visit: the recent searches, the
 * trail of pages and the album being stepped through may name private photos. Only these are removed; the view
 * preferences stay (the HTTP cache is left alone on purpose: private media is hashed and cached for
 * speed, and the gate refuses it without a session). The sign-out form is a plain post; this runs
 * as it is submitted.
 */
function clearPrivateTraces(): void {
  try {
    localStorage.removeItem(RECENTS_KEY);
    sessionStorage.removeItem(TRAIL_KEY);
    sessionStorage.removeItem(CONTEXT_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

export function initSignOut(): void {
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (form instanceof HTMLFormElement && form.getAttribute("action") === "/logout")
      clearPrivateTraces();
  });
}
