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
