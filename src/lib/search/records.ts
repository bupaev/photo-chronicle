import type { GridItem } from "@/lib/grid/item";
import { decodeTuple, tupleLengthOf, TUPLE_LENGTH, type TimelineTuple } from "@/lib/grid/tuples";
import { decodeList } from "@/lib/wire";
import { tagKey } from "./normalize";

/**
 * One photo as shipped in `/data/search.json`: the timeline tuple that renders the item, the
 * normalised searchable text, the tags as written, then the title and the facets (country,
 * city, camera, lens), each an empty string when the photo has none.
 */
export type SearchRecord = [
  ...TimelineTuple,
  text: string,
  tags: string[],
  title: string,
  country: string,
  city: string,
  camera: string,
  lens: string,
];

/** The fields after the grid tuple, in wire order. */
export const SEARCH_FIELDS = [
  "text",
  "tags",
  "title",
  "country",
  "city",
  "camera",
  "lens",
] as const satisfies readonly (keyof SearchEntry)[];

/** Length of a search record: the grid tuple, then `SEARCH_FIELDS`. */
export const SEARCH_RECORD_LENGTH = TUPLE_LENGTH + SEARCH_FIELDS.length;

/**
 * What the browser filters: the item to render, its normalised text, its tag keys, and the
 * title and facet values as written.
 */
export type SearchEntry = {
  item: GridItem;
  text: string;
  tags: string[];
  title: string;
  country: string;
  city: string;
  camera: string;
  lens: string;
};

/** Validates one record fetched by the browser; null when it is malformed. */
export function decodeRecord(value: unknown): SearchEntry | null {
  if (!Array.isArray(value)) return null;
  const tupleLength = tupleLengthOf(value, SEARCH_FIELDS.length);
  if (tupleLength === null) return null;
  const item = decodeTuple(value.slice(0, tupleLength));
  const [text, tags, title, country, city, camera, lens]: unknown[] = value.slice(tupleLength);
  if (!item || typeof text !== "string") return null;
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) return null;
  if (typeof title !== "string" || typeof country !== "string") return null;
  if (typeof city !== "string" || typeof camera !== "string") return null;
  if (typeof lens !== "string") return null;
  return { item, text, tags: tags.map(tagKey), title, country, city, camera, lens };
}

/** Decodes the whole file (see `decodeList`: a bad record is dropped, a bad file throws). */
export function decodeRecords(value: unknown): SearchEntry[] {
  return decodeList(value, decodeRecord, "search file");
}
