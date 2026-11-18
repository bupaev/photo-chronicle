import { RECENTS_KEY } from "@/lib/palette/recents";
import { TRAIL_KEY } from "@/lib/photo/trail";

/**
 * Signing out forgets what the browser kept about a signed-in visit: the recent searches and the
 * trail of pages may name private photos or albums. Only these two are removed; the view
 * preferences stay (the HTTP cache is left alone on purpose: private media is hashed and cached for
 * speed, and the gate refuses it without a session). The sign-out form is a plain post; this runs
 * as it is submitted.
 */
function clearPrivateTraces(): void {
  try {
    localStorage.removeItem(RECENTS_KEY);
    sessionStorage.removeItem(TRAIL_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

export function initSignOut(): void {
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (form instanceof HTMLFormElement && form.getAttribute("action") === "/logout") clearPrivateTraces();
  });
}
