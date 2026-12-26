/**
 * Page lifecycle hooks for the back/forward cache. A page that is left may be kept alive as it
 * is and shown again later, without running any script or raising `storage` events: state that
 * only makes sense while the visitor is on the page must be dropped when it is left, and state
 * that other pages can change must be re-read when it comes back.
 */

/**
 * Runs when the page goes into the back/forward cache (the only way it can be seen again), until
 * `signal` aborts.
 */
export function onPageLeave(handler: () => void, signal?: AbortSignal): void {
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) handler();
  }, signal ? { signal } : {});
}

/** Runs when the page is shown again from the back/forward cache (not on a first load). */
export function onPageRestore(handler: () => void, signal?: AbortSignal): void {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) handler();
  }, signal ? { signal } : {});
}
