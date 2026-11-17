import { encodeTuple } from "@/lib/grid/tuples";
import { cameraLabel, fileName } from "@/lib/photo/format";
import { normalizeText } from "@/lib/search/normalize";
import type { SearchRecord } from "@/lib/search/records";
import type { Photo } from "@/lib/schema";
import { photoToItem } from "./photo-item";

/**
 * The build side of `/data/search.json`: a photo becomes a record. The format itself, and the
 * decoder the browser runs, are in `lib/search/records.ts`.
 */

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
