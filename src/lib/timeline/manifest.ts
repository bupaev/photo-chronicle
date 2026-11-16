export type YearEntry = { year: string; count: number };

/** Years present in a newest-first list, with their photo counts. */
export function buildManifest(items: readonly { takenAt: string }[]): YearEntry[] {
  const years: YearEntry[] = [];
  for (const item of items) {
    const year = item.takenAt.slice(0, 4);
    const last = years[years.length - 1];
    if (last?.year === year) last.count += 1;
    else years.push({ year, count: 1 });
  }
  return years;
}

/** Reads the manifest embedded in the page; malformed entries are dropped. */
export function parseManifest(value: unknown): YearEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const year: unknown = "year" in entry ? entry.year : undefined;
    const count: unknown = "count" in entry ? entry.count : undefined;
    if (typeof year !== "string" || !/^\d{4}$/.test(year)) return [];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return [];
    return [{ year, count }];
  });
}
