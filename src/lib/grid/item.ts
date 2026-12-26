import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { formatDate } from "@/lib/dates";

/** What a photo grid (timeline, album, search) needs to know about a photo. Media paths are derived from it. */
export type GridItem = {
  id: string;
  /** Pixels after EXIF orientation. */
  width: number;
  height: number;
  /** Content hash shared by every media file of the photo. */
  hash8: string;
  /** Average colour from the ThumbHash, six hex digits without `#`. */
  color: string;
  /** Local wall-clock time to the minute, `2026-09-10T14:31`. */
  takenAt: string;
  /**
   * Folder prefix of the media (`u/<slug>/` in an unlisted section); absent on the public site;
   * the eighth field of the wire tuple (an empty string when absent).
   */
  dir?: string;
  /**
   * Whole seconds of a video, rounded to the nearest (as native players show it), at least 1; absent for a photo. The ninth field of the wire
   * tuple (0 when absent).
   */
  duration?: number;
  /** `alt`, else title, else description; empty when the photo has none of them. */
  alt: string;
};

export function aspectRatio(item: Pick<GridItem, "width" | "height">): number {
  return item.width / item.height;
}

/** Alt text: the stored one, otherwise the dictionary fallback with the date. */
export function resolveAlt(item: Pick<GridItem, "alt" | "takenAt">): string {
  if (item.alt !== "") return item.alt;
  return fill(en.timeline.altFallback, { date: formatDate(item.takenAt) });
}
