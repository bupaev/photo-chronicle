import type { Photo } from "@/lib/schema";
import { photoToItem } from "@/lib/timeline/from-photo";
import type { TimelineItem } from "@/lib/timeline/item";
import { decodeTuple, encodeTuple, type TimelineTuple } from "@/lib/timeline/tuples";

/** One photo with coordinates as shipped in `/data/map.json`: the timeline tuple, then lat, lon. */
export type MapRecord = [...TimelineTuple, lat: number, lon: number];

/** A decoded record; shaped to be clustered as is. */
export type MapPoint = {
  id: string;
  lat: number;
  lon: number;
  takenAt: string;
  item: TimelineItem;
};

/** Six decimals are about 11 cm. */
const round = (value: number): number => Math.round(value * 1e6) / 1e6;

/** Build time: null for photos without coordinates. */
export function toMapRecord(photo: Photo): MapRecord | null {
  if (!photo.gps) return null;
  return [...encodeTuple(photoToItem(photo)), round(photo.gps.lat), round(photo.gps.lon)];
}

export function decodeMapRecord(value: unknown): MapPoint | null {
  if (!Array.isArray(value) || value.length !== 9) return null;
  const item = decodeTuple(value.slice(0, 7));
  const lat: unknown = value[7];
  const lon: unknown = value[8];
  if (!item || typeof lat !== "number" || typeof lon !== "number") return null;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { id: item.id, lat, lon, takenAt: item.takenAt, item };
}

/** Decodes the whole file; malformed records are dropped. */
export function decodeMapRecords(value: unknown): MapPoint[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((record) => {
    const point = decodeMapRecord(record);
    return point ? [point] : [];
  });
}
