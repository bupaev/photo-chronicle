import { RECENTS_KEY } from "@/lib/storage-keys";

/** The last searches the visitor chose, kept in `localStorage`. */
export const MAX_RECENTS = 5;

export type Recent = { label: string; href: string };

function isRecent(value: unknown): value is Recent {
  return (
    typeof value === "object" &&
    value !== null &&
    "label" in value &&
    typeof value.label === "string" &&
    value.label !== "" &&
    "href" in value &&
    typeof value.href === "string" &&
    value.href.startsWith("/search/")
  );
}

/** Reads the stored text; anything malformed gives an empty list. */
export function parseRecents(raw: string | null): Recent[] {
  if (raw === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const list: Recent[] = [];
  for (const entry of data) {
    if (!isRecent(entry) || seen.has(entry.href)) continue;
    seen.add(entry.href);
    list.push({ label: entry.label, href: entry.href });
  }
  return list.slice(0, MAX_RECENTS);
}

/** The new choice first; an earlier entry with the same link is moved, not duplicated. */
export function addRecent(list: readonly Recent[], recent: Recent): Recent[] {
  return [recent, ...list.filter((entry) => entry.href !== recent.href)].slice(
    0,
    MAX_RECENTS,
  );
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

/** Storage can be blocked: reading then gives an empty list and writing does nothing. */
export function loadRecents(storage: Storage | undefined): Recent[] {
  try {
    return parseRecents(storage?.getItem(RECENTS_KEY) ?? null);
  } catch {
    return [];
  }
}

export function saveRecents(storage: Storage | undefined, list: readonly Recent[]): void {
  try {
    if (list.length === 0) storage?.removeItem(RECENTS_KEY);
    else storage?.setItem(RECENTS_KEY, JSON.stringify(list));
  } catch {
    // The list then lasts until the page is closed.
  }
}
