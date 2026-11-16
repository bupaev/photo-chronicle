import { cameraLabel, fileName } from "@/lib/photo/format";
import type { Photo } from "@/lib/schema";
import { photoToItem } from "@/lib/grid/from-photo";
import type { TimelineItem } from "@/lib/grid/item";
import {
  decodeTuple,
  encodeTuple,
  TUPLE_LENGTH,
  type TimelineTuple,
} from "@/lib/grid/tuples";
import { normalizeText, tagKey } from "./normalize";

/**
 * One photo as shipped in `/data/search.json`: the timeline tuple that renders the item, the
 * normalised searchable text, the tags as written, then the title and the facets (country,
 * city, camera, lens), each an empty string when the photo has none.
 */
type SearchRecord = [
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
  item: TimelineItem;
  text: string;
  tags: string[];
  title: string;
  country: string;
  city: string;
  camera: string;
  lens: string;
};

/**
 * Everything free text matches against: title, description, tags, album or story title,
 * location parts and file name, normalised and joined with spaces.
 */
export function searchText(photo: Photo, collectionTitle: string | undefined): string {
  const location = photo.location;
  return normalizeText(
    [
      photo.title,
      photo.description,
      ...photo.tags,
      collectionTitle,
      location?.sublocation,
      location?.city,
      location?.state,
      location?.country,
      fileName(photo.file),
    ]
      .filter((part) => part !== undefined)
      .join(" "),
  );
}

/** Build time: `collectionTitle` is the title of the photo's album or story, if any. */
export function toSearchRecord(
  photo: Photo,
  collectionTitle: string | undefined,
): SearchRecord {
  return [
    ...encodeTuple(photoToItem(photo)),
    searchText(photo, collectionTitle),
    photo.tags,
    photo.title ?? "",
    photo.location?.country ?? "",
    photo.location?.city ?? "",
    cameraLabel(photo.camera),
    photo.lens ?? "",
  ];
}

/** Validates one record fetched by the browser; null when it is malformed. */
export function decodeRecord(value: unknown): SearchEntry | null {
  if (!Array.isArray(value) || value.length !== SEARCH_RECORD_LENGTH) return null;
  const item = decodeTuple(value.slice(0, TUPLE_LENGTH));
  const [text, tags, title, country, city, camera, lens]: unknown[] = value.slice(TUPLE_LENGTH);
  if (!item || typeof text !== "string") return null;
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) return null;
  if (typeof title !== "string" || typeof country !== "string") return null;
  if (typeof city !== "string" || typeof camera !== "string") return null;
  if (typeof lens !== "string") return null;
  return { item, text, tags: tags.map(tagKey), title, country, city, camera, lens };
}

/** Decodes the whole file; malformed records are dropped. */
export function decodeRecords(value: unknown): SearchEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((record) => {
    const entry = decodeRecord(record);
    return entry ? [entry] : [];
  });
}
