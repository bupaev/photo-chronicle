/**
 * Finding a photo in the timeline's progressively loaded years (`/?at=<photoId>`, used by the
 * links in story captions). The timeline ships only the newest photos and fetches one file per
 * year, so a deep link has to load years until the photo is there.
 */

/** The query parameter of the deep link. */
export const AT_PARAMETER = "at";

/** Link to a photo's place in the main timeline. */
export function timelineAtHref(photoId: string): string {
  return `/?${AT_PARAMETER}=${encodeURIComponent(photoId)}`;
}

const DATED_ID = /^(\d{4})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/;

/**
 * The year a photo most likely belongs to, from the date its file name starts with
 * (`20260910-dsc00454` is 2026); null when the id has no date. The id is the file name, and the
 * timeline is sorted by the EXIF date, so this is a hint to bound the search, not a guarantee.
 */
export function yearFromPhotoId(id: string): string | null {
  const match = DATED_ID.exec(id);
  const year = match?.[1];
  if (year === undefined) return null;
  return Number(year) >= 1900 && Number(year) <= 2100 ? year : null;
}

/**
 * The years to fetch, in order, to reach a photo: the manifest's years (newest first) up to and
 * including the one the id points at. An id without a date has to look in every year; a dated id
 * whose year the site has no photos from is not worth looking for (empty list).
 */
export function yearsToFetch(years: readonly string[], id: string): string[] {
  const hint = yearFromPhotoId(id);
  if (hint === null) return [...years];
  const index = years.indexOf(hint);
  return index === -1 ? [] : years.slice(0, index + 1);
}
