import { normalizeText, queryWords, tagKey } from "./normalize";
import { FACET_KEYS, isEmptyQuery, type SearchQuery } from "./query";
import type { SearchEntry } from "./records";

/** The query with its words and facet values normalised once, ready to test many entries. */
type Prepared = {
  words: string[];
  tags: string[];
  year: number | null;
  month: number | null;
  facets: [key: (typeof FACET_KEYS)[number], value: string][];
};

function prepare(query: SearchQuery): Prepared {
  return {
    words: queryWords(query.text),
    tags: query.tags.map(tagKey),
    year: query.year,
    month: query.month,
    facets: FACET_KEYS.flatMap((key) => {
      const value = normalizeText(query[key]);
      return value === "" ? [] : [[key, value] as [typeof key, string]];
    }),
  };
}

function matches(entry: SearchEntry, wanted: Prepared): boolean {
  if (!wanted.tags.every((tag) => entry.tags.includes(tag))) return false;
  if (wanted.year !== null) {
    if (Number(entry.item.takenAt.slice(0, 4)) !== wanted.year) return false;
    if (
      wanted.month !== null &&
      Number(entry.item.takenAt.slice(5, 7)) !== wanted.month
    ) {
      return false;
    }
  }
  for (const [key, value] of wanted.facets) {
    if (normalizeText(entry[key]) !== value) return false;
  }
  return wanted.words.every((word) => entry.text.includes(word));
}

/**
 * Entries that match the query, in their original order. Words, tags and every facet combine
 * with AND; an empty query matches everything.
 */
export function filterEntries(
  entries: readonly SearchEntry[],
  query: SearchQuery,
): SearchEntry[] {
  if (isEmptyQuery(query)) return [...entries];
  const wanted = prepare(query);
  return entries.filter((entry) => matches(entry, wanted));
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
