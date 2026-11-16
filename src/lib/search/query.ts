import { tagKey } from "./normalize";

/**
 * The search state kept in the URL:
 * `?q=<text>&tags=bar,evening&year=2026&month=9&country=Germany&city=Berlin&camera=…&lens=…`.
 */
export type SearchQuery = {
  /** Free text as typed. */
  text: string;
  /** Tag keys (see `tagKey`), without duplicates, in the order they were chosen. */
  tags: string[];
  /** Four-digit year of the photo's local date, or null. */
  year: number | null;
  /** 1 to 12; only meaningful together with a year, so it is null when `year` is. */
  month: number | null;
  /** Facet values as written (compared case- and diacritics-insensitively); "" when unset. */
  country: string;
  city: string;
  camera: string;
  lens: string;
};

export const EMPTY_QUERY: SearchQuery = {
  text: "",
  tags: [],
  year: null,
  month: null,
  country: "",
  city: "",
  camera: "",
  lens: "",
};

/** The text facets, which share their parsing and serialising. */
export const FACET_KEYS = ["country", "city", "camera", "lens"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

function isFacetKey(name: string): name is FacetKey {
  return FACET_KEYS.some((key) => key === name);
}

function decode(raw: string): string {
  const spaced = raw.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function unique(values: string[]): string[] {
  return values.filter((value, index) => value !== "" && values.indexOf(value) === index);
}

function integerInRange(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

/**
 * Reads a query string (`location.search`, with or without the leading `?`). Tags are split on
 * the raw commas before decoding, so a tag that contains a comma (`%2C`) stays in one piece.
 * Unknown parameters and out-of-range numbers are ignored; a malformed escape is kept as typed.
 */
export function parseQuery(search: string): SearchQuery {
  const query: SearchQuery = { ...EMPTY_QUERY, tags: [] };
  let tags: string[] = [];
  for (const pair of search.replace(/^\?/, "").split("&")) {
    const separator = pair.indexOf("=");
    const name = separator === -1 ? pair : pair.slice(0, separator);
    const value = separator === -1 ? "" : pair.slice(separator + 1);
    if (name === "q") query.text = decode(value);
    else if (name === "tags") tags = value.split(",").map((tag) => tagKey(decode(tag)));
    else if (name === "year") query.year = integerInRange(decode(value), 1000, 9999);
    else if (name === "month") query.month = integerInRange(decode(value), 1, 12);
    else if (isFacetKey(name)) query[name] = decode(value).trim();
  }
  if (query.text.trim() === "") query.text = "";
  query.tags = unique(tags);
  if (query.year === null) query.month = null;
  return query;
}

/** The query string for a state: `?q=bar&tags=a,b&year=2026`, or "" when nothing is set. */
export function serializeQuery(query: SearchQuery): string {
  const parts: string[] = [];
  if (query.text.trim() !== "") parts.push(`q=${encodeURIComponent(query.text)}`);
  const tags = unique(query.tags.map(tagKey));
  if (tags.length > 0) parts.push(`tags=${tags.map(encodeURIComponent).join(",")}`);
  if (query.year !== null) {
    parts.push(`year=${query.year}`);
    if (query.month !== null) parts.push(`month=${query.month}`);
  }
  for (const key of FACET_KEYS) {
    const value = query[key].trim();
    if (value !== "") parts.push(`${key}=${encodeURIComponent(value)}`);
  }
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

/** True when no parameter narrows the results. */
export function isEmptyQuery(query: SearchQuery): boolean {
  return serializeQuery(query) === "";
}

/** Link to the results page for a query. */
export function searchHref(query: Partial<SearchQuery>): string {
  return `/search/${serializeQuery({ ...EMPTY_QUERY, ...query })}`;
}

/** Link to the search page filtered by one tag. */
export function tagSearchHref(tag: string): string {
  return searchHref({ tags: [tag] });
}

/** Link to the results page filtered by one text facet (country, city, camera, lens). */
export function facetSearchHref(key: FacetKey, value: string): string {
  return searchHref({ [key]: value });
}
