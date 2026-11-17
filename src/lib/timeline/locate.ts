/**
 * Deep links into the timeline's progressively loaded years (`/?at=<photoId>`, used by the links
 * in story captions). The timeline ships only the newest photos and fetches one file per year, so
 * the loader (`scripts/timeline-loader.ts`) loads years, newest first, until the photo is there.
 *
 * It deliberately does not use the date a photo id may start with (`20260910-dsc00454`): the id
 * is the file name and the timeline is ordered by the EXIF capture time, so the two can disagree
 * (a wrong camera clock, a re-exported file). Every year is searched before giving up.
 */

/** The query parameter of the deep link. */
export const AT_PARAMETER = "at";

/** Link to a photo's place in the main timeline. */
export function timelineAtHref(photoId: string): string {
  return `/?${AT_PARAMETER}=${encodeURIComponent(photoId)}`;
}
