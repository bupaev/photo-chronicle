import type { Platform } from "./platform";
import { allShortcuts, physicalKey, type PageKind, type Shortcut } from "./registry";

/**
 * Matching a key event against the shortcut registry, and the one policy that decides whether a
 * match may act. Pure: the DOM listener in `src/scripts/hotkeys.ts` only feeds it events.
 *
 * Matching: the key is compared as the character it produces (`?` is whatever key makes a `?` on
 * the layout). When that fails and the key is one character outside ASCII (a Russian, Greek or
 * Hebrew layout), the physical key (`code`) is compared with the US position of the shortcut's
 * key, so `L` works on the physical L key in any layout. An ASCII key is never second-guessed:
 * on AZERTY the physical Q key types "a" and must not fire the shortcut bound to "q".
 * Modifiers must match exactly (a shortcut without `mod` does not fire with Ctrl,
 * Cmd or Alt held; Shift is ignored only for symbols and digits, whose `key` already carries it)
 * and AltGraph, which some layouts report as Ctrl+Alt, counts as no modifier.
 */

/** The parts of a `KeyboardEvent` that matter here. */
export type KeyEventLike = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** `KeyboardEvent.code`, the physical key; used only when `key` is a non-ASCII character. */
  code?: string;
  /** `getModifierState("AltGraph")` */
  altGraph?: boolean;
};

export type ShortcutMatch = {
  shortcut: Shortcut;
  /** The alternative that matched. */
  combination: readonly string[];
  /** The registry token of the key that matched (`left` for ArrowLeft in "arrows"). */
  key: string;
};

const NAMED: Readonly<Record<string, string>> = {
  Escape: "esc",
  Enter: "enter",
  " ": "space",
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Home: "home",
  End: "end",
};

/** Which key tokens a named key can stand for (`arrows` is any of the four). */
const GROUPS: Readonly<Record<string, readonly string[]>> = {
  arrows: ["left", "right", "up", "down"],
  updown: ["up", "down"],
};

/** Tokens that are not a key on the keyboard. */
const NOT_KEYS = new Set(["mod", "scroll"]);

/** One character outside ASCII: what a non-Latin layout types. */
function isNonAscii(key: string): boolean {
  const chars = [...key];
  return chars.length === 1 && (chars[0]?.codePointAt(0) ?? 0) > 127;
}

/** Whether the physical key of the event is where the US layout has `token`. */
function samePhysicalKey(token: string, event: KeyEventLike): boolean {
  if (event.code === undefined || !isNonAscii(event.key)) return false;
  const physical = physicalKey(token);
  if (physical === undefined || physical.code !== event.code) return false;
  return physical.shift !== true || event.shiftKey;
}

function isLetter(token: string): boolean {
  return token.length === 1 && token.toLowerCase() !== token.toUpperCase();
}

/** The registry token for what was pressed, if `token` is a key that it can be. */
function keyToken(token: string, event: KeyEventLike, modified: boolean): string | null {
  if (NOT_KEYS.has(token)) return null;
  const pressed = NAMED[event.key];
  if (pressed !== undefined) {
    const accepts = GROUPS[token] ?? [token];
    return accepts.includes(pressed) ? pressed : null;
  }
  if (token.length !== 1) return null;
  // With a modifier the key reports the plain letter; without one the case is part of the key.
  const same =
    modified && isLetter(token)
      ? event.key.toLowerCase() === token
      : event.key === token;
  return same || samePhysicalKey(token, event) ? token : null;
}

function matchCombination(
  tokens: readonly string[],
  event: KeyEventLike,
  platform: Platform,
): string | null {
  const last = tokens.at(-1);
  if (last === undefined) return null;
  const modified = tokens.includes("mod");
  // AltGraph is how some layouts type characters like `[` or `/`: not a modifier of ours.
  const ctrl = event.ctrlKey && event.altGraph !== true;
  const alt = event.altKey && event.altGraph !== true;
  const [primary, other] = platform === "apple" ? [event.metaKey, ctrl] : [ctrl, event.metaKey];
  if (primary !== modified || other || alt) return null;
  // Shift belongs to the key for symbols and digits (`?`, `+`); anywhere else it is a modifier.
  const symbol = last.length === 1 && !isLetter(last) && !modified;
  if (event.shiftKey && !symbol) return null;
  return keyToken(last, event, modified);
}

/**
 * The shortcuts the dispatcher handles that this event matches, in registry order; empty when it
 * matches none. More than one shortcut can claim a key (ArrowLeft is "previous photo" and, while
 * zoomed, "pan"): the dispatcher picks among them.
 */
export function matchShortcut(event: KeyEventLike, platform: Platform): ShortcutMatch[] {
  const matches: ShortcutMatch[] = [];
  for (const shortcut of allShortcuts()) {
    if (shortcut.handled !== "dispatcher") continue;
    for (const combination of shortcut.keys) {
      const key = matchCombination(combination, event, platform);
      if (key === null) continue;
      matches.push({ shortcut, combination, key });
      break;
    }
  }
  return matches;
}

/** What is going on when a shortcut is pressed. */
export type FireContext = {
  /** Focus is in a field that takes text (not a slider, switch or button). */
  textEntry: boolean;
  /** The open overlay, if any. */
  overlay: string | null;
  page: PageKind;
};

/**
 * The central policy. A shortcut fires only on the page kinds it applies to; while an overlay is
 * open only the shortcuts that belong to it and the toggle of that same overlay fire, and when none
 * is open the overlay-bound ones do not; and keys that would be typed (no modifier) stand back
 * while the focus is in a text field.
 */
export function mayFire(match: ShortcutMatch, context: FireContext): boolean {
  const { shortcut, combination } = match;
  if (shortcut.appliesTo && !shortcut.appliesTo.includes(context.page)) return false;
  if (context.overlay === null) {
    if (shortcut.scope !== undefined) return false;
  } else if (shortcut.scope !== context.overlay && shortcut.toggles !== context.overlay) {
    return false;
  }
  return !context.textEntry || combination.includes("mod");
}

/** Combinations with a modifier are claimed from the browser (Cmd/Ctrl+K) even when they do not fire. */
export function claimsBrowserKey(match: ShortcutMatch): boolean {
  return match.combination.includes("mod");
}
