import { en } from "@/i18n/en";
import { fill } from "@/i18n/format";
import { formatMonth } from "@/lib/timeline/dates";
import { EMPTY_QUERY, type SearchQuery } from "./query";

/** One active search parameter as shown in the results bar. */
export type Chip = { key: string; label: string };

const FACET_CHIPS = ["country", "city", "camera", "lens"] as const;

function dateLabel(year: number, month: number | null): string {
  if (month === null) return fill(en.search.chips.year, { year: String(year) });
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const name = formatMonth(key).split(" ")[0] ?? "";
  return fill(en.search.chips.month, { month: name, year: String(year) });
}

/** The chips of a query, in a stable order: text, date, tags, then facets. */
export function queryChips(query: SearchQuery): Chip[] {
  const chips: Chip[] = [];
  if (query.text.trim() !== "") {
    chips.push({
      key: "text",
      label: fill(en.search.chips.text, { text: query.text.trim() }),
    });
  }
  if (query.year !== null) {
    chips.push({ key: "date", label: dateLabel(query.year, query.month) });
  }
  for (const tag of query.tags) {
    chips.push({ key: `tag:${tag}`, label: fill(en.search.chips.tag, { value: tag }) });
  }
  for (const key of FACET_CHIPS) {
    const value = query[key].trim();
    if (value === "") continue;
    chips.push({ key, label: fill(en.search.chips[key], { value }) });
  }
  return chips;
}

/** The query without the parameter behind `key` (a key from `queryChips`). */
export function removeChip(query: SearchQuery, key: string): SearchQuery {
  if (key === "text") return { ...query, text: "" };
  if (key === "date") return { ...query, year: null, month: null };
  if (key.startsWith("tag:")) {
    const tag = key.slice(4);
    return { ...query, tags: query.tags.filter((candidate) => candidate !== tag) };
  }
  for (const facet of FACET_CHIPS) {
    if (key === facet) return { ...query, [facet]: "" };
  }
  return query;
}

/** Text for the recents list: the chips of a single choice, joined. */
export function describeQuery(query: Partial<SearchQuery>): string {
  return queryChips({ ...EMPTY_QUERY, ...query })
    .map((chip) => chip.label)
    .join(" · ");
}
