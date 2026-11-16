import { tagKey } from "./normalize";

/** The search state kept in the URL: `?q=<text>&tags=bar,evening`. */
export type SearchQuery = {
  /** Free text as typed. */
  text: string;
  /** Tag keys (see `tagKey`), without duplicates, in the order they were chosen. */
  tags: string[];
};

export const EMPTY_QUERY: SearchQuery = { text: "", tags: [] };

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

/**
 * Reads a query string (`location.search`, with or without the leading `?`). Tags are split on
 * the raw commas before decoding, so a tag that contains a comma (`%2C`) stays in one piece.
 * Unknown parameters are ignored; a malformed escape is kept as typed.
 */
export function parseQuery(search: string): SearchQuery {
  let text = "";
  let tags: string[] = [];
  for (const pair of search.replace(/^\?/, "").split("&")) {
    const separator = pair.indexOf("=");
    const name = separator === -1 ? pair : pair.slice(0, separator);
    const value = separator === -1 ? "" : pair.slice(separator + 1);
    if (name === "q") text = decode(value);
    if (name === "tags") tags = value.split(",").map((tag) => tagKey(decode(tag)));
  }
  return { text: text.trim() === "" ? "" : text, tags: unique(tags) };
}

/** The query string for a state: `?q=bar&tags=a,b`, or an empty string when nothing is set. */
export function serializeQuery(query: SearchQuery): string {
  const parts: string[] = [];
  if (query.text.trim() !== "") parts.push(`q=${encodeURIComponent(query.text)}`);
  const tags = unique(query.tags.map(tagKey));
  if (tags.length > 0) parts.push(`tags=${tags.map(encodeURIComponent).join(",")}`);
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

/** Link to the search page filtered by one tag. */
export function tagSearchHref(tag: string): string {
  return `/search/${serializeQuery({ text: "", tags: [tag] })}`;
}
