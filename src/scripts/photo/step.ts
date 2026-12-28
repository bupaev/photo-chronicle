import { extendHistoryTrail, restoreHistoryTrail } from "@/scripts/photo/back";
import { hasContext, showContextIn } from "@/scripts/photo/context";

/**
 * A step to another photo without leaving the document: the next photo's page is fetched ahead, and its
 * `.page` replaces this one once the photo and the thumbnails can be painted. A real navigation makes the
 * browser itself blink (Chrome on Android repaints its bars and shows a progress line every time).
 *
 * The links stay links: a new tab, a page without scripts, a failed request or a newer build of the site
 * all take the ordinary way. Every step is a history entry with the photo's own address.
 *
 * An arrow pressed while a photo is still on its way counts from that photo, not from the one on screen,
 * so quick presses add up; the photos in between are not shown.
 */

const PHOTO_PATH = /^(?:\/u\/[^/]+)?\/photo\/[^/]+\/$/;
/** The longest wait for images before the page is shown with their placeholders, ms. */
const IMAGES_MS = 300;

/** Starts the scripts of the photo just put in place. */
type Arrive = (page: HTMLElement) => void;

/** The pages of the neighbours, by address. */
let prepared = new Map<string, Promise<Document | null>>();
type Direction = "prev" | "next";

/** A photo on its way: its `.page` once that is fetched, and the arrows pressed before it was. */
type Awaited = { address: string; page: HTMLElement | null; pressed: Direction[] };

/** The address of the photo on screen, and the photo being waited for, whose address is the current one. */
let shown = "";
let awaited: Awaited | null = null;

const addressOf = (url: URL | Location): string => url.pathname + url.search;

/** The direction of an arrow; null for any other link, such as those of the filmstrip. */
function directionOf(link: HTMLAnchorElement): Direction | null {
  return link.rel === "prev" || link.rel === "next" ? link.rel : null;
}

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
  async function show(address: string, scrollUp: boolean, pressed: Direction[] = []): Promise<void> {
    const arriving: Awaited = { address, page: null, pressed };
    awaited = arriving;
    const loading = prepared.get(address) ?? load(address);
    // Its content moves into this document, so it serves once.
    prepared.delete(address);
    const next = await loading;
    if (awaited !== arriving) return;
    const page = next?.querySelector<HTMLElement>(".page");
    if (!next || !page) {
      location.reload();
      return;
    }
    arriving.page = page;
    const [direction, ...rest] = arriving.pressed;
    if (direction && stepFrom(page, direction, rest)) return;
    document.adoptNode(page);
    await imagesReady(page);
    if (awaited !== arriving) return;
    awaited = null;

    leave();
    shown = address;
    document.documentElement.toggleAttribute("data-context-pending", !hasContext(location.search));
    putInPlace(next, page);
    if (scrollUp) window.scrollTo({ top: 0, behavior: "instant" });
    arrive(page);
  }

  /** Makes the address the current one and shows its photo. */
  function step(address: string, pressed: Direction[] = []): void {
    // At once, not when the photo is ready: Safari's own Back skips an entry that no gesture has made.
    const from = location.href;
    history.pushState(null, "", address);
    extendHistoryTrail(from);
    void show(address, true, pressed);
  }

  /** Steps on from a photo that is not on screen yet; false when it has no arrow in this direction. */
  function stepFrom(page: HTMLElement, direction: Direction, pressed: Direction[] = []): boolean {
    const link = page.querySelector<HTMLAnchorElement>(`a[rel=${direction}][href]:not([hidden])`);
    if (!link) return false;
    step(addressOf(new URL(link.href)), pressed);
    return true;
  }

  // A held key (an arrow, or Enter on a link) goes on when the photo is there, not ahead of it.
  let keyHeld = false;
  const holdKey = (event: KeyboardEvent): void => {
    keyHeld = event.type === "keydown" && event.repeat;
  };
  document.addEventListener("keydown", holdKey, { capture: true });
  document.addEventListener("keyup", holdKey, { capture: true });

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest<HTMLAnchorElement>(".main a[href]");
    if (!link || link.origin !== location.origin || !PHOTO_PATH.test(link.pathname)) return;
    event.preventDefault();
    const address = addressOf(new URL(link.href));
    const direction = directionOf(link);
    if (awaited && direction) {
      // Until the context is known the neighbours are the timeline's, which may be wrong.
      if (keyHeld || !hasContext(location.search)) return;
      if (awaited.page) stepFrom(awaited.page, direction);
      else awaited.pressed.push(direction);
      return;
    }
    if (address !== awaited?.address) step(address);
  });

  // Safari on iPhone drops the first tap after a swipe whose photo has left the document, unless the
  // document listens for touches.
  document.addEventListener("touchstart", () => undefined, { passive: true });

  window.addEventListener("popstate", () => {
    const address = addressOf(location);
    restoreHistoryTrail();
    // Back to the photo on screen while another one was on its way, or only the hash has changed.
    if (address === shown) awaited = null;
    else void show(address, false);
  });
}
