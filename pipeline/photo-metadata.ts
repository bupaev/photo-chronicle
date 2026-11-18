/**
 * Photo-specific: maps the raw EXIF, XMP and IPTC tags that ExifTool returns to the metadata fields
 * of the index (`photoMetadataSchema`). Pure; the tags are read in `exif-reader.ts`.
 */
import { z } from "zod";
import type { Photo, PhotoMetadata } from "../src/lib/schema.ts";
import { parseFileNameDate } from "./folder-name.ts";
import { normalizeName } from "./people.ts";

/** A value as ExifTool reports it: a scalar, a list, or absent. */
export type RawValue = string | number | readonly string[] | undefined;

/**
 * A region of the image as MWG regions describe it (XMP-mwg-rs): the rectangle is normalised and
 * `x`, `y` are the CENTRE of the region, `w`, `h` its size.
 */
export type RawRegion = {
  name?: string;
  type?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};

/**
 * Tag values relevant to the index, named after the source tags in the mapping table of
 * docs/architecture.md. Dates are ExifTool's raw text ("2026:09:10 14:31:53.4+01:00").
 */
export type RawExif = {
  xmpTitle?: RawValue;
  iptcObjectName?: RawValue;
  xmpDescription?: RawValue;
  iptcCaptionAbstract?: RawValue;
  exifImageDescription?: RawValue;
  xmpAltText?: RawValue;
  xmpSubject?: RawValue;
  iptcKeywords?: RawValue;
  /** XMP-lr:WeightedFlatSubject, the flat keyword list Lightroom writes. */
  weightedFlatSubject?: RawValue;
  /** XMP-iptcExt:PersonInImage */
  personInImage?: RawValue;
  /** XMP-mwg-rs regions (RegionList of RegionInfo). */
  regions?: readonly RawRegion[];
  dateTimeOriginal?: RawValue;
  createDate?: RawValue;
  offsetTimeOriginal?: RawValue;
  offsetTimeDigitized?: RawValue;
  make?: RawValue;
  model?: RawValue;
  lensModel?: RawValue;
  focalLength?: RawValue;
  focalLength35?: RawValue;
  fNumber?: RawValue;
  exposureTime?: RawValue;
  iso?: RawValue;
  gpsLatitude?: RawValue;
  gpsLongitude?: RawValue;
  gpsLatitudeRef?: RawValue;
  gpsLongitudeRef?: RawValue;
  /** IPTC:Sub-location */
  sublocation?: RawValue;
  /** XMP-iptcCore:Location, the XMP twin of the IPTC sub-location (what Lightroom writes). */
  xmpLocation?: RawValue;
  city?: RawValue;
  state?: RawValue;
  /** IPTC:Province-State */
  iptcProvinceState?: RawValue;
  country?: RawValue;
  /** IPTC:Country-PrimaryLocationName */
  iptcCountryName?: RawValue;
};

/**
 * Bump when the tag-to-field mapping changes: cached photos are re-mapped (without
 * re-encoding) on the next run.
 */
export const METADATA_MAPPING_VERSION = 2;

/**
 * What the tags say about who and what is in a photo and whether it may be shown
 * (`visibility.ts` decides). Cached beside the photo, because the people registry and the folder's
 * visibility can change without the photo changing.
 */
export const photoFactsSchema = z.object({
  /** People recognised in the photo: PersonInImage and the names of face regions, de-duplicated. */
  names: z.array(z.string().min(1)),
  /** Face regions; `name` is absent for a face without a name (it does not affect visibility). Normalised, top-left corner. */
  faces: z.array(
    z.object({
      name: z.string().min(1).optional(),
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      w: z.number().min(0).max(1),
      h: z.number().min(0).max(1),
    }),
  ),
  /** A face region without a name. */
  /** The Lightroom keyword `private`. */
  privateKeyword: z.boolean(),
  /** The keywords as listed (before person names and `private` are taken out). */
  keywords: z.array(z.string().min(1)),
});

export type PhotoFacts = z.infer<typeof photoFactsSchema>;

export const NO_FACTS: PhotoFacts = {
  names: [],
  faces: [],
  privateKeyword: false,
  keywords: [],
};

export type MappingResult = {
  metadata: PhotoMetadata;
  facts: PhotoFacts;
  warnings: string[];
};

function toList(value: RawValue): string[] {
  if (value === undefined) return [];
  const items = typeof value === "object" ? value : [value];
  const result: string[] = [];
  for (const item of items) {
    const text = String(item).trim();
    if (text !== "" && !result.includes(text)) result.push(text);
  }
  return result;
}

/** First non-empty trimmed string among the candidates, in priority order. */
export function firstString(...candidates: RawValue[]): string | undefined {
  for (const candidate of candidates) {
    const [first] = toList(candidate);
    if (first !== undefined) return first;
  }
  return undefined;
}

/** First candidate that yields a non-empty list; trimmed, empty dropped, de-duplicated. */
export function firstList(...candidates: RawValue[]): string[] {
  for (const candidate of candidates) {
    const list = toList(candidate);
    if (list.length > 0) return list;
  }
  return [];
}

const PRIVATE_KEYWORD = "private";

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const round5 = (value: number): number => Math.round(value * 1e5) / 1e5;

/** Everything the tags say about people and privacy (see `photoFactsSchema`). */
export function extractFacts(raw: RawExif): PhotoFacts {
  const names: string[] = [];
  const addName = (name: string) => {
    if (!names.some((known) => normalizeName(known) === normalizeName(name))) names.push(name);
  };
  for (const name of toList(raw.personInImage)) addName(name);

  const faces: PhotoFacts["faces"] = [];
  for (const region of raw.regions ?? []) {
    // A region without a type is kept as a face. A face without a name does not affect visibility:
    // it is stored (for the future People section) but only named people decide privacy.
    if (region.type !== undefined && region.type.trim().toLowerCase() !== "face") continue;
    const name = region.name?.trim();
    if (name !== undefined && name !== "") addName(name);
    const { x, y, w, h } = region;
    if (x === undefined || y === undefined || w === undefined || h === undefined) continue;
    faces.push({
      ...(name === undefined || name === "" ? {} : { name }),
      x: round5(clamp01(x - w / 2)),
      y: round5(clamp01(y - h / 2)),
      w: round5(clamp01(w)),
      h: round5(clamp01(h)),
    });
  }

  const keywords = firstList(raw.xmpSubject, raw.iptcKeywords);
  const every = [
    ...toList(raw.xmpSubject),
    ...toList(raw.iptcKeywords),
    ...toList(raw.weightedFlatSubject),
  ];
  return {
    names,
    faces,
    privateKeyword: every.some((keyword) => keyword.toLowerCase() === PRIVATE_KEYWORD),
    keywords,
  };
}

/** Tags without the keyword `private` and without any of `names` (case and Unicode form ignored). */
export function stripTags(keywords: readonly string[], names: readonly string[]): string[] {
  const hidden = new Set([PRIVATE_KEYWORD, ...names.map(normalizeName)]);
  return keywords.filter((keyword) => !hidden.has(normalizeName(keyword)));
}

function toNumber(value: RawValue): number | undefined {
  const text = firstString(value);
  if (text === undefined) return undefined;
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : undefined;
}

function toPositive(value: RawValue): number | undefined {
  const number = toNumber(value);
  return number !== undefined && number > 0 ? number : undefined;
}

/** "1/60" stays as is; numbers become "1/N" below one second, otherwise plain text. */
export function formatShutter(value: RawValue): string | undefined {
  const text = firstString(value);
  if (text === undefined) return undefined;
  if (text.includes("/")) return text;
  const seconds = Number(text);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  if (seconds >= 1) return String(seconds);
  const denominator = Math.round(1 / seconds);
  return Math.abs(1 / denominator - seconds) < seconds * 0.01
    ? `1/${denominator}`
    : String(seconds);
}

type CaptureTime = {
  takenAt: string;
  /** "+01:00" or null */
  utcOffset: string | null;
};

const DATE_TIME =
  /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/;

function normalizeOffset(text: string | undefined): string | null {
  if (text === undefined) return null;
  if (text === "Z") return "+00:00";
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(text);
  if (!match) return null;
  return `${match[1]}${match[2]}:${match[3]}`;
}

/** Parses ExifTool date text into local wall-clock time plus the offset it carries, if any. */
export function parseExifDateTime(value: RawValue): CaptureTime | null {
  const text = firstString(value);
  if (text === undefined) return null;
  const match = DATE_TIME.exec(text);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, zone] = match;
  if (year === "0000") return null;
  return {
    takenAt: `${year}-${month}-${day}T${hour}:${minute}:${second}`,
    utcOffset: normalizeOffset(zone),
  };
}

/**
 * DateTimeOriginal (+ OffsetTimeOriginal), then CreateDate, then the date prefix of the file
 * name at 00:00:00. The last fallback carries a warning; null means no date could be found.
 */
export function resolveCaptureTime(
  raw: RawExif,
  fileName: string,
): { time: CaptureTime; warning?: string } | null {
  const original = parseExifDateTime(raw.dateTimeOriginal);
  if (original) {
    const offset =
      normalizeOffset(firstString(raw.offsetTimeOriginal)) ?? original.utcOffset;
    return { time: { takenAt: original.takenAt, utcOffset: offset } };
  }
  const created = parseExifDateTime(raw.createDate);
  if (created) {
    const offset =
      normalizeOffset(firstString(raw.offsetTimeDigitized)) ?? created.utcOffset;
    return { time: { takenAt: created.takenAt, utcOffset: offset } };
  }
  const date = parseFileNameDate(fileName);
  if (!date) return null;
  return {
    time: { takenAt: `${date}T00:00:00`, utcOffset: null },
    warning: `${fileName}: no capture time in EXIF, using the file name date ${date} at 00:00:00`,
  };
}

function toSignedCoordinate(
  value: RawValue,
  ref: RawValue,
  negativeRef: "S" | "W",
  limit: number,
): number | undefined {
  const number = toNumber(value);
  if (number === undefined) return undefined;
  const refText = firstString(ref)?.toUpperCase();
  const signed = refText?.startsWith(negativeRef) && number > 0 ? -number : number;
  return Math.abs(signed) <= limit ? signed : undefined;
}

export function mapGps(raw: RawExif): Photo["gps"] {
  const lat = toSignedCoordinate(raw.gpsLatitude, raw.gpsLatitudeRef, "S", 90);
  const lon = toSignedCoordinate(raw.gpsLongitude, raw.gpsLongitudeRef, "W", 180);
  if (lat === undefined || lon === undefined) return undefined;
  return { lat, lon };
}

function pickDefined<T extends Record<string, unknown>>(object: T): T | undefined {
  const hasValue = Object.values(object).some((value) => value !== undefined);
  if (!hasValue) return undefined;
  const entries = Object.entries(object).filter(([, value]) => value !== undefined);
  return Object.fromEntries(entries) as T;
}

function mapExposure(raw: RawExif): Photo["exposure"] {
  return pickDefined({
    focalLength: toPositive(raw.focalLength),
    focalLength35: toPositive(raw.focalLength35),
    aperture: toPositive(raw.fNumber),
    shutter: formatShutter(raw.exposureTime),
    iso: toPositive(raw.iso),
  });
}

/** Maps raw tags to the metadata part of a Photo, following the mapping table in docs/architecture.md. */
export function mapMetadata(raw: RawExif, fileName: string): MappingResult | null {
  const capture = resolveCaptureTime(raw, fileName);
  if (!capture) return null;
  const facts = extractFacts(raw);
  const metadata: PhotoMetadata = {
    takenAt: capture.time.takenAt,
    utcOffset: capture.time.utcOffset,
    title: firstString(raw.xmpTitle, raw.iptcObjectName),
    description: firstString(
      raw.xmpDescription,
      raw.iptcCaptionAbstract,
      raw.exifImageDescription,
    ),
    alt: firstString(raw.xmpAltText),
    // Person names are also keywords in Lightroom's output: they never become tags.
    tags: stripTags(facts.keywords, facts.names),
    camera: pickDefined({ make: firstString(raw.make), model: firstString(raw.model) }),
    lens: firstString(raw.lensModel),
    exposure: mapExposure(raw),
    gps: mapGps(raw),
    location: pickDefined({
      sublocation: firstString(raw.sublocation, raw.xmpLocation),
      city: firstString(raw.city),
      state: firstString(raw.state, raw.iptcProvinceState),
      country: firstString(raw.country, raw.iptcCountryName),
    }),
  };
  const withoutUndefined = Object.fromEntries(
    Object.entries(metadata).filter(([, value]) => value !== undefined),
  ) as PhotoMetadata;
  return {
    metadata: withoutUndefined,
    facts,
    warnings: capture.warning ? [capture.warning] : [],
  };
}
