/** `view-transition-name` of the one element that morphs between a thumbnail and the photo. */
export const HERO_NAME = "photo-hero";

/** `/photo/<id>/`, capturing the encoded id. */
const PHOTO_PATH = "^/photo/([^/]+)/?$";
/** Pages whose photos link to the photo page: timeline, album, story, tag and search results. */
const GRID_PATH = "^(/|/album/[^/]+/?|/story/[^/]+/?|/tag/[^/]+/?|/search/?)$";

/**
 * Source of the inline script that morphs a grid thumbnail into the photo page's main image
 * and back, with cross-document view transitions. It is inline, not a bundled module, because
 * `pagereveal` fires before deferred scripts run and the listener must exist by then.
 *
 * `pageswap` (old page) and `pagereveal` (new page) name the one element that takes part at
 * navigation time: never every thumbnail. Nothing happens where the events do not exist or
 * with reduced motion.
 *
 * Chromium skips a cross-document transition when the new page is revealed before it can start
 * (typically while the document is hidden: a background tab, or a window without focus) and
 * rejects a promise with an InvalidStateError, "Transition was aborted because of invalid state.
 * Page already revealed". Skipping is the correct outcome (an ordinary navigation), but the
 * promise is internal (it is not the `viewTransition` of the event, which is null then), so
 * the page can only keep the console clean by cancelling that one unhandled rejection.
 */
export function viewTransitionScript(): string {
  const config = JSON.stringify({ name: HERO_NAME, photo: PHOTO_PATH, grid: GRID_PATH });
  return `(function (config) {
  if (!("PageSwapEvent" in window) || !("PageRevealEvent" in window)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var photoPath = new RegExp(config.photo);
  var gridPath = new RegExp(config.grid);
  var clearOutgoing = null;
  function noop() {}
  function photoId(path) {
    var match = photoPath.exec(path);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch (error) { return null; }
  }
  function pathOf(url) { return new URL(url, location.href).pathname; }
  function swallow(transition) {
    if (!transition) return null;
    [transition.ready, transition.finished, transition.updateCallbackDone].forEach(function (promise) {
      if (promise && promise.catch) promise.catch(noop);
    });
    return transition;
  }
  function visible(element) {
    var rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
      rect.top < innerHeight && rect.left < innerWidth;
  }
  function thumbnail(id) {
    var prefix = "/photo/" + encodeURIComponent(id) + "/";
    var links = document.querySelectorAll("a[href^='/photo/']");
    for (var index = 0; index < links.length; index++) {
      var href = links[index].getAttribute("href") || "";
      if (href.indexOf(prefix) !== 0) continue;
      var image = links[index].querySelector("img");
      if (image && visible(image)) return image;
    }
    return null;
  }
  function photo() { return document.querySelector("figure.photo"); }
  /** What to name on the page that is being left (from, to are paths). */
  function outgoing(from, to) {
    var target = photoId(to);
    if (gridPath.test(from) && target !== null) return thumbnail(target);
    if (photoId(from) !== null && gridPath.test(to)) return photo();
    return null;
  }
  /** What to name on the page that is being shown. */
  function incoming(from, to) {
    var source = photoId(from);
    if (gridPath.test(from) && photoId(to) !== null) return photo();
    if (source !== null && gridPath.test(to)) return thumbnail(source);
    return null;
  }
  function name(element) {
    if (!element) return noop;
    element.style.viewTransitionName = config.name;
    return function () { element.style.viewTransitionName = ""; };
  }
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    if (reason && reason.name === "InvalidStateError" &&
        /^Transition was aborted/.test(String(reason.message))) event.preventDefault();
  });
  window.addEventListener("pageswap", function (event) {
    var transition = swallow(event.viewTransition);
    var url = event.activation && event.activation.entry && event.activation.entry.url;
    if (!transition || !url) return;
    clearOutgoing = name(outgoing(location.pathname, pathOf(url)));
  });
  window.addEventListener("pagereveal", function (event) {
    var transition = swallow(event.viewTransition);
    var activation = window.navigation && window.navigation.activation;
    var url = activation && activation.from && activation.from.url;
    if (!transition || !url) return;
    var clear = name(incoming(pathOf(url), location.pathname));
    transition.finished.then(clear, clear);
  });
  // A page restored from the back/forward cache must not keep the name it was left with.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted && clearOutgoing) clearOutgoing();
  });
})(${config});`;
}
