import { formatCoordinates } from "@/lib/photo/format";
import type { Photo } from "@/lib/schema";

/** `Title / Place / 2026-09-10`: the heading of cards and of album and story pages. */
export function formatHeading(entry: {
  title: string;
  place?: string | undefined;
  date?: string | undefined;
}): string {
  return [entry.title, entry.place, entry.date]
    .filter((part) => part !== undefined && part !== "")
    .join(" / ");
}

/** The caption of a story photo: time and coordinates, each an empty string when the photo has none. */
export function blockCaptionParts(photo: Pick<Photo, "takenAt" | "gps">): {
  time: string;
  coordinates: string;
} {
  return {
    time: photo.takenAt.slice(11, 16),
    coordinates: photo.gps ? formatCoordinates(photo.gps) : "",
  };
}
