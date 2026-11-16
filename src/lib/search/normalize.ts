/**
 * Text used for matching: lower case, without combining marks (so "café" matches "cafe") and
 * with single spaces. Note that "й" and "ё" fold to "и" and "е", which is what a lenient search
 * should do.
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Identity of a tag: tags that differ only in case are the same tag. */
export function tagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

/** Words of a free-text query, normalised; empty input gives no words. */
export function queryWords(text: string): string[] {
  const normalized = normalizeText(text);
  return normalized === "" ? [] : normalized.split(" ");
}
