import { extendHistoryTrail } from "@/scripts/photo/back";
import { hasContext, showContextIn } from "@/scripts/photo/context";

/**
 * A step to another photo without leaving the document: the next photo's page is fetched ahead, and its
 * `.page` replaces this one once the photo and the thumbnails can be painted. A real navigation makes the
 * browser itself blink (Chrome on Android repaints its bars and shows a progress line every time).
 *
 * The links stay links: a new tab, a page without scripts, a failed request or a newer build of the site
 * all take the ordinary way. Every step is a history entry with the photo's own address.
 */

const PHOTO_PATH = /^(?:\/u\/[^/]+)?\/photo\/[^/]+\/$/;
/** The longest wait for images before the page is shown with their placeholders, ms. */
const IMAGES_MS = 300;

/** Starts the scripts of the photo just put in place. */
type Arrive = (page: HTMLElement) => void;

/** The pages of the neighbours, by address. */
let prepared = new Map<string, Promise<Document | null>>();
/** The address of the photo on screen, and of the one being waited for. */
let shown = "";
let awaited: string | null = null;

const addressOf = (url: URL | Location): string => url.pathname + url.search;

/** Styles and scripts come from the document, so a page of another build cannot be put into it. */
function sameBuild(next: Document): boolean {
  const assets = (page: Document): string[] =>
    [...page.querySelectorAll("link[rel=stylesheet], script[src]")].map(
      (element) => element.getAttribute("href") ?? element.getAttribute("src") ?? "",
    );
  const here = new Set(assets(document));
  return assets(next).every((asset) => here.has(asset));
}

/** The photo's page with its context in place; null when it cannot be stepped to. */
async function load(address: string): Promise<Document | null> {
  try {
    const response = await fetch(address);
    if (!response.ok || response.redirected) return null;
    const next = new DOMParser().parseFromString(await response.text(), "text/html");
    if (!next.querySelector(".page[data-photo-id]") || !sameBuild(next)) return null;
    showContextIn(next, new URL(address, location.href).search);
    return next;
  } catch {
    return null;
  }
}

/** Fetches the previous and next photos' pages, and the thumbnails of their filmstrips. */
export function prepareNeighbours(): void {
  const before = prepared;
  prepared = new Map();
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    "a[rel=prev][href]:not([hidden]), a[rel=next][href]:not([hidden])",
  )) {
    const address = addressOf(new URL(link.href));
    const page = before.get(address) ?? load(address);
    prepared.set(address, page);
    void page.then((next) => {
      for (const { src } of next?.querySelectorAll<HTMLImageElement>("[data-filmstrip] img") ?? []) {
        const image = new Image();
        image.fetchPriority = "low";
        image.src = src;
      }
    });
  }
}

async function imagesReady(page: HTMLElement): Promise<void> {
  const images = page.querySelectorAll<HTMLImageElement>("img[data-photo-image], [data-filmstrip] img");
  await Promise.race([
    Promise.allSettled([...images].map((image) => image.decode())),
    new Promise((resolve) => setTimeout(resolve, IMAGES_MS)),
  ]);
}

function putInPlace(next: Document, page: HTMLElement): void {
  document.title = next.title;
  const canonical = next.querySelector("link[rel=canonical]")?.getAttribute("href");
  if (canonical) document.querySelector("link[rel=canonical]")?.setAttribute("href", canonical);
  const status = document.querySelector("[data-step-status]");
  if (status) status.textContent = page.querySelector("h1")?.textContent ?? "";

  // The keyboard stays on the arrow it pressed.
  const rel = document.activeElement?.getAttribute("rel");
  document.querySelector(".page")?.replaceWith(page);
  if (rel === "prev" || rel === "next") {
    page.querySelector<HTMLElement>(`a[rel=${rel}]`)?.focus({ preventScroll: true });
  }
}

export function setUpSteps(leave: () => void, arrive: Arrive): void {
  shown = addressOf(location);

  /** Shows the photo of the address, which is already the current one. */
  async function show(address: string, scrollUp: boolean): Promise<void> {
    awaited = address;
    const loading = prepared.get(address) ?? load(address);
    // Its content moves into this document, so it serves once.
    prepared.delete(address);
    const next = await loading;
    if (awaited !== address) return;
    const page = next?.querySelector<HTMLElement>(".page");
    if (!next || !page) {
      location.reload();
      return;
    }
    document.adoptNode(page);
    await imagesReady(page);
    if (awaited !== address) return;
    awaited = null;

    leave();
    shown = address;
    document.documentElement.toggleAttribute("data-context-pending", !hasContext(location.search));
    putInPlace(next, page);
    if (scrollUp) window.scrollTo({ top: 0, behavior: "instant" });
    arrive(page);
  }

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest<HTMLAnchorElement>(".main a[href]");
    if (!link || link.origin !== location.origin || !PHOTO_PATH.test(link.pathname)) return;
    event.preventDefault();
    const address = addressOf(new URL(link.href));
    if (address === awaited) return;
    // At once, not when the photo is ready: Safari's own Back skips an entry that no gesture has made.
    const from = location.href;
    history.pushState(null, "", address);
    extendHistoryTrail(from);
    void show(address, true);
  });

  // Safari on iPhone drops the first tap after a swipe whose photo has left the document, unless the
  // document listens for touches.
  document.addEventListener("touchstart", () => undefined, { passive: true });

  window.addEventListener("popstate", () => {
    const address = addressOf(location);
    // Back to the photo on screen while another one was on its way, or only the hash has changed.
    if (address === shown) awaited = null;
    else void show(address, false);
  });
}
