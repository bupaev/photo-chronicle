import {
  claimsBrowserKey,
  matchShortcut,
  mayFire,
  type ShortcutMatch,
} from "@/lib/shortcuts/match";
import { currentPlatform } from "@/lib/shortcuts/platform";
import type { DispatchedId } from "@/lib/shortcuts/registry";
import { activeOverlay } from "@/scripts/overlays/host";
import { pageKind } from "@/scripts/page-kind";

/**
 * The one keyboard listener of the site. Page code registers what a shortcut does with
 * `onShortcut(id, handler)`; which keys the shortcut has, and the policy that decides whether it
 * may act (not while composing text, not when the event is already handled, not while typing in a
 * text field, modifiers exactly as declared, only what belongs to the open overlay), are in
 * `src/lib/shortcuts`.
 */

type Handler = (event: KeyboardEvent, match: ShortcutMatch) => void;

type Options = {
  /** The handler applies only while this is true (otherwise the next registration is tried). */
  when?: () => boolean;
  /** Removes the registration when it aborts. */
  signal?: AbortSignal;
};

type Registration = { handler: Handler; when: (() => boolean) | undefined };

const registrations = new Map<string, Registration[]>();
const platform = currentPlatform();

/** Registers what a shortcut does. */
export function onShortcut(id: DispatchedId, handler: Handler, options: Options = {}): void {
  const entry: Registration = { handler, when: options.when };
  registrations.set(id, [...(registrations.get(id) ?? []), entry]);
  options.signal?.addEventListener("abort", () => {
    registrations.set(
      id,
      (registrations.get(id) ?? []).filter((candidate) => candidate !== entry),
    );
  });
}

/** Fields that take text, but not a slider, switch, checkbox or button: single keys are typing there. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("textarea, select") !== null) return true;
  return target.closest("input:not([type=range], [type=checkbox], [type=radio])") !== null;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  const matches = matchShortcut(
    {
      key: event.key,
      code: event.code,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      altGraph: event.getModifierState("AltGraph"),
    },
    platform,
  );
  if (matches.length === 0) return;
  const context = { textEntry: isTextEntry(event.target), overlay: activeOverlay(), page: pageKind() };
  let claimed = false;
  for (const match of matches) {
    if (!mayFire(match, context)) {
      claimed ||= claimsBrowserKey(match);
      continue;
    }
    const registration = registrations
      .get(match.shortcut.id)
      ?.find((candidate) => candidate.when?.() ?? true);
    if (!registration) continue;
    event.preventDefault();
    registration.handler(event, match);
    return;
  }
  if (claimed) event.preventDefault();
}

export function initHotkeys(): void {
  document.addEventListener("keydown", onKeydown);
}
