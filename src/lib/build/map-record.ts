import { encodeTuple } from "@/lib/grid/tuples";
import type { MapRecord } from "@/lib/map/records";
import type { Photo } from "@/lib/schema";
import { photoToItem } from "./photo-item";

/**
 * The build side of `/data/map.json`: a photo with coordinates becomes a record. The format and
 * the decoder the browser runs are in `lib/map/records.ts`.
 */

/** Six decimals are about 11 cm. */
const round = (value: number): number => Math.round(value * 1e6) / 1e6;

/** Build time: null for photos without coordinates. */
export function toMapRecord(photo: Photo): MapRecord | null {
  if (!photo.gps) return null;
  return [...encodeTuple(photoToItem(photo)), round(photo.gps.lat), round(photo.gps.lon)];
}
