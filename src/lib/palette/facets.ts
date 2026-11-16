import { normalizeText } from "@/lib/search/normalize";
import type { SearchEntry } from "@/lib/search/records";

/** A facet value and the number of photos that have it. */
export type FacetCount = { value: string; count: number };

export type MonthCount = { year: number; month: number; count: number };

export type Facets = {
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
