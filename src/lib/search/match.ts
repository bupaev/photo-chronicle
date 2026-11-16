import { queryWords, tagKey } from "./normalize";
import type { SearchQuery } from "./query";
import type { SearchEntry } from "./records";

/** Free-text words and tags both combine with AND; an empty query matches everything. */
export function matches(
  entry: SearchEntry,
  words: readonly string[],
  tags: readonly string[],
) {
  if (!tags.every((tag) => entry.tags.includes(tag))) return false;
  return words.every((word) => entry.text.includes(word));
}

/** Entries that match the query, in their original order. */
export function filterEntries(
  entries: readonly SearchEntry[],
  query: SearchQuery,
): SearchEntry[] {
  const words = queryWords(query.text);
  const tags = query.tags.map(tagKey);
  if (words.length === 0 && tags.length === 0) return [...entries];
  return entries.filter((entry) => matches(entry, words, tags));
}

export type TagCount = { key: string; label: string; count: number };

/** Every tag with its photo count: most used first, then alphabetical. */
export function countTags(photoTags: readonly (readonly string[])[]): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const tags of photoTags) {
    for (const key of new Set(tags.map(tagKey))) {
      const label = tags.find((tag) => tagKey(tag) === key) ?? key;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { key, label, count: 1 });
    }
  }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}
