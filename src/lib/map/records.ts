import { decodeList } from "@/lib/wire";
import type { GridItem } from "@/lib/grid/item";
import { decodeTuple, tupleLengthOf, TUPLE_LENGTH, type TimelineTuple } from "@/lib/grid/tuples";

/** One photo with coordinates as shipped in `/data/map.json`: the timeline tuple, then lat, lon. */
export type MapRecord = [...TimelineTuple, lat: number, lon: number];

/** Length of a map record: the grid tuple, then latitude and longitude. */
export const MAP_RECORD_LENGTH = TUPLE_LENGTH + 2;

/** A decoded record; shaped to be clustered as is. */
export type MapPoint = {
  id: string;
  lat: number;
  lon: number;
  takenAt: string;
  item: GridItem;
};

export function decodeMapRecord(value: unknown): MapPoint | null {
  if (!Array.isArray(value)) return null;
  // The coordinates follow the grid tuple, whichever of its two lengths it has.
  const tupleLength = tupleLengthOf(value, 2);
  if (tupleLength === null) return null;
  const item = decodeTuple(value.slice(0, tupleLength));
  const lat: unknown = value[tupleLength];
  const lon: unknown = value[tupleLength + 1];
  if (!item || typeof lat !== "number" || typeof lon !== "number") return null;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { id: item.id, lat, lon, takenAt: item.takenAt, item };
}

/** Decodes the whole file (see `decodeList`: a bad record is dropped, a bad file throws). */
export function decodeMapRecords(value: unknown): MapPoint[] {
  return decodeList(value, decodeMapRecord, "map file");
}
