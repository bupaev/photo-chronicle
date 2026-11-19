import { decodeList } from "@/lib/wire";
import type { GridItem } from "./item";

/**
 * `[id, width, height, hash8, color, takenAt, alt, dir, duration]`: the compact form shipped per year.
 * `dir` is the media folder of a non-public photo (`private/`, `u/<slug>/`), empty for a public one, so
 * the thumbnail's URL is right wherever the browser builds it from the data. `duration` is 0 for a photo
 * and the length of a video in whole seconds, rounded to the nearest, at least 1.
 */
export type TimelineTuple = [
  id: string,
  width: number,
  height: number,
  hash8: string,
  color: string,
  takenAt: string,
  alt: string,
  dir: string,
  duration: number,
];

/** The fields of a tuple in wire order. The search and map records start with this tuple. */
export const TUPLE_FIELDS = [
  "id",
  "width",
  "height",
  "hash8",
  "color",
  "takenAt",
  "alt",
  "dir",
  "duration",
] as const satisfies readonly (keyof GridItem)[];

/** Number of fields in a tuple; records that extend it begin their own fields at this index. */
export const TUPLE_LENGTH = TUPLE_FIELDS.length;

/**
 * Length of the tuple before `duration` existed. Data and scripts of the previous release still
 * circulate for a while (a cached file, an open tab), so decoders accept both lengths.
 */
export const LEGACY_TUPLE_LENGTH = TUPLE_LENGTH - 1;

/** The length a tuple-led record has, given its own length and the number of fields after the tuple. */
export function tupleLengthOf(record: readonly unknown[], extraFields: number): number | null {
  if (record.length === TUPLE_LENGTH + extraFields) return TUPLE_LENGTH;
  if (record.length === LEGACY_TUPLE_LENGTH + extraFields) return LEGACY_TUPLE_LENGTH;
  return null;
}

export function encodeTuple(item: GridItem): TimelineTuple {
  return [
    item.id,
    item.width,
    item.height,
    item.hash8,
    item.color,
    item.takenAt,
    item.alt,
    item.dir ?? "",
    item.duration ?? 0,
  ];
}

const isPositiveInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/** Validates one tuple fetched from the browser; returns null when it is malformed. */
export function decodeTuple(value: unknown): GridItem | null {
  if (!Array.isArray(value)) return null;
  if (value.length !== TUPLE_LENGTH && value.length !== LEGACY_TUPLE_LENGTH) return null;
  const [id, width, height, hash8, color, takenAt, alt, dir, duration = 0]: unknown[] = value;
  if (typeof id !== "string" || id === "") return null;
  if (!isPositiveInt(width) || !isPositiveInt(height)) return null;
  if (typeof hash8 !== "string" || !/^[0-9a-f]{8}$/.test(hash8)) return null;
  if (typeof color !== "string" || !/^[0-9a-f]{6}$/.test(color)) return null;
  if (typeof takenAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(takenAt)) {
    return null;
  }
  if (typeof alt !== "string") return null;
  if (typeof dir !== "string" || !/^(?:private\/|u\/[A-Za-z0-9_-]{22}\/)?$/.test(dir)) return null;
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 0) return null;
  return {
    id,
    width,
    height,
    hash8,
    color,
    takenAt,
    alt,
    ...(dir === "" ? {} : { dir }),
    ...(duration === 0 ? {} : { duration }),
  };
}

/** Decodes a year file (see `decodeList`: a bad record is dropped, a bad file throws). */
export function decodeYear(value: unknown): GridItem[] {
  return decodeList(value, decodeTuple, "timeline file");
}
