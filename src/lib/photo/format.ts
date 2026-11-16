import type { Photo } from "@/lib/schema";
import { formatDate } from "@/lib/dates";
import { photoToItem } from "@/lib/grid/from-photo";
import { resolveAlt } from "@/lib/grid/item";

/** Pure formatting for the photo page. Everything works on the stored wall-clock values. */

/** `"10 September 2026, 16:24"` from a local wall-clock `takenAt`; never shifted by time zone. */
export function formatDateTime(takenAt: string): string {
  return `${formatDate(takenAt)}, ${takenAt.slice(11, 16)}`;
}

/** The title, or the formatted date (no time) when the photo has none. */
export function resolveTitle(photo: Pick<Photo, "title" | "takenAt">): string {
  return photo.title ?? formatDate(photo.takenAt);
}

/** Alt text: the stored one, else title, else description, else "Photo taken on <date>". */
export function photoAlt(photo: Photo): string {
  return resolveAlt(photoToItem(photo));
}

/** `70 mm`, `24.5 mm`. */
function formatFocalLength(millimetres: number): string {
  return `${trimNumber(millimetres, 1)} mm`;
}

/** `ƒ/4`, `ƒ/2.8`. */
export function formatAperture(aperture: number): string {
  return `ƒ/${trimNumber(aperture, 1)}`;
}

/**
 * Shutter from the ExifTool display string: fractions stay (`1/160 s`), a second or more is
 * written as a plain number (`2 s`, `2.5 s`), anything else is shown as stored.
 */
export function formatShutter(shutter: string): string {
  const fraction = /^(\d+)\/(\d+)$/.exec(shutter);
  if (fraction) {
    const [, numerator = "", denominator = ""] = fraction;
    const value = Number(numerator) / Number(denominator);
    if (Number(denominator) !== 0 && value >= 1) return `${trimNumber(value, 1)} s`;
    return `${shutter} s`;
  }
  const seconds = Number(shutter);
  if (Number.isFinite(seconds) && seconds > 0) return `${trimNumber(seconds, 1)} s`;
  return `${shutter} s`;
}

/** `70 mm · ƒ/4 · 1/160 s · ISO 5000`; missing parts are skipped, empty when nothing is known. */
export function formatExposure(exposure: Photo["exposure"]): string {
  if (!exposure) return "";
  const focal = exposure.focalLength ?? exposure.focalLength35;
  return [
    focal === undefined ? undefined : formatFocalLength(focal),
    exposure.aperture === undefined ? undefined : formatAperture(exposure.aperture),
    exposure.shutter === undefined ? undefined : formatShutter(exposure.shutter),
    exposure.iso === undefined ? undefined : `ISO ${trimNumber(exposure.iso, 0)}`,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/** `4096 × 2731`. */
export function formatPixelSize(width: number, height: number): string {
  return `${width} × ${height}`;
}

/** `52.5208° N, 13.4094° E`: four decimals, hemisphere letters instead of signs. */
export function formatCoordinates(gps: NonNullable<Photo["gps"]>): string {
  const lat = `${Math.abs(gps.lat).toFixed(4)}° ${gps.lat < 0 ? "S" : "N"}`;
  const lon = `${Math.abs(gps.lon).toFixed(4)}° ${gps.lon < 0 ? "W" : "E"}`;
  return `${lat}, ${lon}`;
}

/** Sublocation, city, state and country joined with commas; consecutive duplicates are dropped. */
export function formatLocation(location: Photo["location"]): string {
  if (!location) return "";
  const parts = [
    location.sublocation,
    location.city,
    location.state,
    location.country,
  ].filter((part) => part !== undefined && part.trim() !== "");
  return parts.filter((part, index) => part !== parts[index - 1]).join(", ");
}

/** One part of the location line; `facet` is set where the part is a searchable city or country. */
type LocationPart = { text: string; facet: "city" | "country" | null };

/**
 * The parts `formatLocation` joins, with the city and the country marked so that the photo
 * page can link them to the results page. A part equal to the previous one is dropped.
 */
export function locationParts(location: Photo["location"]): LocationPart[] {
  if (!location) return [];
  const candidates: LocationPart[] = [
    { text: location.sublocation ?? "", facet: null },
    { text: location.city ?? "", facet: "city" },
    { text: location.state ?? "", facet: null },
    { text: location.country ?? "", facet: "country" },
  ];
  const parts = candidates.filter((part) => part.text.trim() !== "");
  return parts.filter((part, index) => part.text !== parts[index - 1]?.text);
}

/** OpenStreetMap link centred on the photo at zoom 16 with a marker. */
export function osmUrl(gps: NonNullable<Photo["gps"]>): string {
  return `https://www.openstreetmap.org/?mlat=${gps.lat}&mlon=${gps.lon}#map=16/${gps.lat}/${gps.lon}`;
}

/** Camera name without repeating the make when the model already starts with it. */
export function formatCamera(camera: Photo["camera"]): string {
  if (!camera) return "";
  const { make, model } = camera;
  if (make && model && model.toLowerCase().startsWith(make.toLowerCase())) return model;
  return [make, model].filter((part) => part !== undefined).join(" ");
}

/** The camera as shown to visitors: the model (`ILCE-7CM2`), else the make. */
export function cameraLabel(camera: Photo["camera"]): string {
  return camera?.model ?? camera?.make ?? "";
}

/** File name only, without the folders of the content root. */
export function fileName(file: string): string {
  return file.split("/").at(-1) ?? file;
}

/** Up to `digits` decimals without trailing zeros: `4`, `2.8`. */
function trimNumber(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}
