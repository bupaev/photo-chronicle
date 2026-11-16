import { filterEntries } from "@/lib/search/match";
import { normalizeText } from "@/lib/search/normalize";
import { serializeQuery, type SearchQuery } from "@/lib/search/query";
import type { SearchEntry } from "@/lib/search/records";

/** A facet value and the number of photos that have it. */
export type FacetCount = { value: string; count: number };

type MonthCount = { year: number; month: number; count: number };

type Facets = {
  years: FacetCount[];
  months: MonthCount[];
  countries: FacetCount[];
  cities: FacetCount[];
  tags: FacetCount[];
  cameras: FacetCount[];
  lenses: FacetCount[];
};

/** Most photos first, then alphabetical. */
function byCount(a: FacetCount, b: FacetCount): number {
  return b.count - a.count || a.value.localeCompare(b.value);
}

/**
 * Counts values that differ only in case or diacritics together; the first spelling seen is
 * the one shown. Empty values are skipped.
 */
function tally(values: Iterable<string>): FacetCount[] {
  const counts = new Map<string, FacetCount>();
  for (const value of values) {
    if (value === "") continue;
    const key = normalizeText(value);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { value, count: 1 });
  }
  return [...counts.values()].sort(byCount);
}

/** Every facet of a set of entries. Years and months are newest first. */
export function buildFacets(entries: readonly SearchEntry[]): Facets {
  const years = new Map<number, number>();
  const months = new Map<string, MonthCount>();
  for (const { item } of entries) {
    const year = Number(item.takenAt.slice(0, 4));
    const month = Number(item.takenAt.slice(5, 7));
    years.set(year, (years.get(year) ?? 0) + 1);
    const key = item.takenAt.slice(0, 7);
    const existing = months.get(key);
    if (existing) existing.count += 1;
    else months.set(key, { year, month, count: 1 });
  }
  return {
    years: [...years]
      .sort((a, b) => b[0] - a[0])
      .map(([year, count]) => ({ value: String(year), count })),
    months: [...months.values()].sort((a, b) => b.year - a.year || b.month - a.month),
    countries: tally(entries.map((entry) => entry.country)),
    cities: tally(entries.map((entry) => entry.city)),
    tags: tally(entries.flatMap((entry) => entry.tags)),
    cameras: tally(entries.map((entry) => entry.camera)),
    lenses: tally(entries.map((entry) => entry.lens)),
  };
}

/** Facets by entry list and by the query that narrows it; the palette asks on every keystroke. */
const cache = new WeakMap<readonly SearchEntry[], Map<string, Facets>>();
const MAX_QUERIES_PER_LIST = 16;

/**
 * The facets of the entries that match `base` without its free text. The result depends only on
 * the entries and `base`, so typing in the palette reuses it; a new entry list (the data is
 * loaded once) starts a fresh cache.
 */
export function facetsFor(entries: readonly SearchEntry[], base: SearchQuery): Facets {
  const key = serializeQuery({ ...base, text: "" });
  let byQuery = cache.get(entries);
  if (!byQuery || byQuery.size >= MAX_QUERIES_PER_LIST) {
    byQuery = new Map();
    cache.set(entries, byQuery);
  }
  let facets = byQuery.get(key);
  if (!facets) {
    facets = buildFacets(filterEntries(entries, { ...base, text: "" }));
    byQuery.set(key, facets);
  }
  return facets;
}
