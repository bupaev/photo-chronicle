/**
 * The tooltips of the navigation rail: one shared `popover="manual"` element, filled from the
 * hovered or keyboard-focused trigger's `data-rail-tip` and placed at its right. Our own instead of
 * the ui-sdk tooltip because of weight: that cost about 40 KB gzip on every page, phones included,
 * for a line of text. A trigger with `data-rail-tip-compact` has a tip only while the rail is
 * compact (its label is visible otherwise). Touch never opens one, and a browser without popover
 * has none.
 */

/** How long the pointer rests on a trigger before its tip opens. */
const OPEN_DELAY_MS = 400;
/** After a tip was left, the next one opens at once for this long: moving along the rail. */
const WARM_MS = 300;

/** Starts the tooltips; the returned function closes an open one (the rail changed its width). */
export function initRailTips(rail: HTMLElement, isCompact: () => boolean): () => void {
  const element = rail.querySelector<HTMLElement>("[data-rail-tip-popover]");
  if (!element || !Object.hasOwn(HTMLElement.prototype, "popover")) return () => undefined;
  const tip: HTMLElement = element;

  let shown: HTMLElement | undefined;
  let timer: number | undefined;
  let leftAt = -Infinity;
  const isOpen = (): boolean => tip.matches(":popover-open");

  function triggerOf(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>("[data-rail-tip]") : null;
  }

  function hasTip(trigger: HTMLElement): boolean {
    return isCompact() || !trigger.hasAttribute("data-rail-tip-compact");
  }

  /** The trigger the pointer enters or leaves; a move inside one trigger is neither. */
  function crossed(event: PointerEvent): HTMLElement | null {
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return null;
    const trigger = triggerOf(event.target);
    const inside = event.relatedTarget instanceof Node && trigger?.contains(event.relatedTarget);
    return inside ? null : trigger;
  }

  function show(trigger: HTMLElement): void {
    window.clearTimeout(timer);
    shown = trigger;
    const rect = trigger.getBoundingClientRect();
    tip.textContent = trigger.getAttribute("data-rail-tip");
    tip.style.left = `${rect.right + 4}px`;
    tip.style.top = `${rect.top + rect.height / 2}px`;
    if (!isOpen()) tip.showPopover();
  }

  function close(): void {
    window.clearTimeout(timer);
    if (isOpen()) tip.hidePopover();
  }

  /** The pointer or the focus moved on: the next tip may open at once. */
  function leave(): void {
    if (isOpen()) leftAt = performance.now();
    close();
  }

  /** A press, a scroll, Escape or leaving the page: closed, and the next tip waits again. */
  function dismiss(): void {
    leftAt = -Infinity;
    close();
  }

  rail.addEventListener("pointerover", (event) => {
    const trigger = crossed(event);
    if (!trigger || !hasTip(trigger)) return;
    window.clearTimeout(timer);
    if (isOpen() || performance.now() - leftAt < WARM_MS) show(trigger);
    else timer = window.setTimeout(() => show(trigger), OPEN_DELAY_MS);
  });
  rail.addEventListener("pointerout", (event) => {
    if (crossed(event)) leave();
  });
  rail.addEventListener("focusin", (event) => {
    const trigger = triggerOf(event.target);
    if (trigger?.matches(":focus-visible") && hasTip(trigger)) show(trigger);
  });
  rail.addEventListener("focusout", leave);
  rail.addEventListener("pointerdown", dismiss);
  rail.addEventListener("click", dismiss);
  // In a low window Tab scrolls the rail to the focused item: its tip follows instead of closing.
  function onScroll(): void {
    if (isOpen() && shown?.matches(":focus-visible")) show(shown);
    else dismiss();
  }
  rail.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pagehide", dismiss);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss();
  });
  return dismiss;
}
