import { en } from "@/i18n/en";
import {
  NAMED_KEYS,
  orderGroups,
  type NamedKey,
  type PageKind,
  type Shortcut,
  type ShortcutGroup,
} from "./registry";
import { escapeHtml } from "@/lib/html";

/** The shortcuts dialog's list markup; the registry decides what is in it. */

function isNamed(token: string): token is NamedKey {
  return (NAMED_KEYS as readonly string[]).includes(token);
}

type KeyCap = { label: string; name: string | null };

const LABELS: Partial<Record<NamedKey, string>> = en.shortcuts.keys;
const NAMES: Partial<Record<NamedKey, string>> = en.shortcuts.keyNames;

/** What a key token looks like: the platform decides what `mod` is. */
export function keyCap(token: string, apple: boolean): KeyCap {
  if (!isNamed(token)) return { label: token.toUpperCase(), name: null };
  if (token === "mod") {
    const id = apple ? "modApple" : "modOther";
    return { label: en.shortcuts.keys[id], name: en.shortcuts.keyNames[id] };
  }
  return { label: LABELS[token] ?? token, name: NAMES[token] ?? null };
}

/** `KeyboardEvent.key` names for `aria-keyshortcuts`; keys that are not one key have none. */
const ARIA_KEYS: Partial<Record<NamedKey, string>> = {
  esc: "Escape",
  enter: "Enter",
  space: "Space",
  left: "ArrowLeft",
  right: "ArrowRight",
  up: "ArrowUp",
  down: "ArrowDown",
  home: "Home",
  end: "End",
};

function ariaToken(token: string, apple: boolean, modified: boolean): string | null {
  if (!isNamed(token)) {
    if (token === "+") return "Plus";
    return modified ? token.toUpperCase() : token;
  }
  if (token === "mod") return apple ? "Meta" : "Control";
  return ARIA_KEYS[token] ?? null;
}

/**
 * The `aria-keyshortcuts` value of a shortcut: each alternative that is made of single keys,
 * separated by spaces (`Meta+K /`). Alternatives like "any arrow" or "scroll" have no name.
 */
export function ariaKeyShortcuts(shortcut: Shortcut, apple: boolean): string {
  return shortcut.keys
    .flatMap((tokens) => {
      const modified = tokens.length > 1;
      const names = tokens.map((token) => ariaToken(token, apple, modified));
      return names.every((name): name is string => name !== null) ? [names.join("+")] : [];
    })
    .join(" ");
}

/** What a shortcut's first key combination looks like as text: `S`, `?`, `⌘K`, `Ctrl K`. */
export function shortcutText(shortcut: Shortcut, apple: boolean): string {
  const tokens = shortcut.keys[0] ?? [];
  return tokens.map((token) => keyCap(token, apple).label).join(apple ? "" : " ");
}

function combination(tokens: readonly string[], apple: boolean): string {
  return tokens
    .map((token) => {
      const { label, name } = keyCap(token, apple);
      const spoken = name === null ? "" : ` aria-label="${escapeHtml(name)}"`;
      return `<kbd${spoken}>${escapeHtml(label)}</kbd>`;
    })
    .join("");
}

function row(shortcut: Shortcut, apple: boolean): string {
  const alternatives = shortcut.keys
    .map((tokens) => `<span class="sc-combo">${combination(tokens, apple)}</span>`)
    .join(`<span class="sc-or">${escapeHtml(en.shortcuts.or)}</span>`);
  return (
    `<li class="sc-row"><span class="sc-text">` +
    `${escapeHtml(en.shortcuts.actions[shortcut.description])}</span>` +
    `<span class="sc-keys">${alternatives}</span></li>`
  );
}

function group(entry: ShortcutGroup, apple: boolean): string {
  const heading = escapeHtml(`sc-heading-${entry.id}`);
  return (
    `<section class="sc-group" aria-labelledby="${heading}">` +
    `<h3 class="sc-heading" id="${heading}">${escapeHtml(en.shortcuts.groups[entry.id])}</h3>` +
    `<ul class="sc-list">${entry.shortcuts.map((shortcut) => row(shortcut, apple)).join("")}</ul>` +
    `</section>`
  );
}

export function renderShortcuts(page: PageKind, apple: boolean): string {
  return orderGroups(page)
    .map((entry) => group(entry, apple))
    .join("");
}
