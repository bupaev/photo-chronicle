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
  /** XMP-lr:HierarchicalSubject: `Parent|Child|Leaf` paths, Lightroom's keyword tree. */
  hierarchicalSubject?: RawValue;
  /** XMP-iptcExt:PersonInImage */
  personInImage?: RawValue;
  /** XMP-mwg-rs regions (RegionList of RegionInfo). */
  regions?: readonly RawRegion[];
  /** `RegionInfo` was present but could not be read as a list of regions: the faces are unknown. */
  regionsUnreadable?: boolean;
  /** EXIF Artist, else XMP Creator: copied into a photo's download. */
  artist?: RawValue;
  /** EXIF Copyright, else XMP Rights or IPTC Copyright Notice: copied into a photo's download. */
  copyright?: RawValue;
  dateTimeOriginal?: RawValue;
  createDate?: RawValue;
  /** QuickTime:CreationDate, the Apple capture time of a video, with its zone. */
  creationDate?: RawValue;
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
export const METADATA_MAPPING_VERSION = 5;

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
  /** The keyword `private` in any keyword field or at any level of a keyword path (`keywords`). */
  privateKeyword: z.boolean(),
  /**
   * The normalised union of every keyword field (XMP Subject, IPTC Keywords, WeightedFlatSubject,
   * HierarchicalSubject), before person names and `private` are taken out. One entry per distinct
   * keyword, written as a path (`Parent|Child|Leaf`; a flat keyword is a path of one). The private
   * check and the published tags both come from this one list, so they cannot disagree.
   */
  keywords: z.array(z.string().min(1)),
  /** RegionInfo was there but unreadable: faces may exist that nothing names (`needs-review`). */
  regionsUnreadable: z.boolean().default(false),
  /** Held back as `needs-review` for a reason outside the tags: a video no Lightroom catalogue could vouch for. */
  needsReview: z.boolean().optional(),
});

export type PhotoFacts = z.infer<typeof photoFactsSchema>;

export const NO_FACTS: PhotoFacts = {
  names: [],
  faces: [],
  privateKeyword: false,
  keywords: [],
  regionsUnreadable: false,
};

export type MappingResult = {
  metadata: PhotoMetadata;
  facts: PhotoFacts;
  warnings: string[];
};

/** The trimmed, non-empty texts of a value, as often as they are listed. */
function toItems(value: RawValue): string[] {
  if (value === undefined) return [];
  const items = typeof value === "object" ? value : [value];
  return items.map((item) => String(item).trim()).filter((text) => text !== "");
}

function toList(value: RawValue): string[] {
  return [...new Set(toItems(value))];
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
/** The separator of a keyword path in XMP-lr:HierarchicalSubject. */
const PATH_SEPARATOR = "|";

/**
 * The parents under which Lightroom (and others) file the names of people. A keyword below one of
 * these is a person even when the photo has no PersonInImage or face region to say so.
 */
const PEOPLE_PARENTS: ReadonlySet<string> = new Set(["people", "person", "persons"]);

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const round5 = (value: number): number => Math.round(value * 1e5) / 1e5;

/** The levels of a keyword path, trimmed, empty ones dropped. A flat keyword is a path of one level. */
export function keywordLevels(keyword: string): string[] {
  return keyword
    .split(PATH_SEPARATOR)
    .map((level) => level.trim())
    .filter((level) => level !== "");
}

/** The leaf of a keyword path: the keyword a person would read as the tag. */
export function keywordLeaf(keyword: string): string {
  return keywordLevels(keyword).at(-1) ?? "";
}

/** Whether `keyword` is, or has at some level, the keyword `private` (case and Unicode form ignored). */
function isPrivateKeyword(keyword: string): boolean {
  return keywordLevels(keyword).some((level) => normalizeName(level) === PRIVATE_KEYWORD);
}

/** The levels above the leaf are the people's parent (`People|Anna`): the leaf is a person. */
export function isUnderPeopleParent(keyword: string): boolean {
  return keywordLevels(keyword)
    .slice(0, -1)
    .some((level) => PEOPLE_PARENTS.has(normalizeName(level)));
}

/**
 * The normalised union of every keyword field: each keyword once, as a path with trimmed levels,
 * in the order the fields are listed. Two keywords are the same when their normalised paths are.
 */
function keywordUnion(raw: RawExif): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const field of [raw.xmpSubject, raw.iptcKeywords, raw.weightedFlatSubject, raw.hierarchicalSubject]) {
    for (const keyword of toList(field)) {
      const levels = keywordLevels(keyword);
      if (levels.length === 0) continue;
      const key = levels.map(normalizeName).join(PATH_SEPARATOR);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(levels.join(PATH_SEPARATOR));
    }
  }
  return result;
}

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

  // A person named only by a hierarchical keyword (`People|Anna`) is a person like one named in
  // `PersonInImage`: the leaf is the name, so it decides visibility, is listed in the people index and is
  // searched for by `pnpm check:leaks`.
  const keywords = keywordUnion(raw);
  for (const keyword of keywords) {
    const leaf = keywordLeaf(keyword);
    if (leaf !== "" && isUnderPeopleParent(keyword)) addName(leaf);
  }
  return {
    names,
    faces,
    privateKeyword: keywords.some(isPrivateKeyword),
    keywords,
    regionsUnreadable: raw.regionsUnreadable === true,
  };
}

/**
 * The tags to publish: the leaf of every keyword of the union, once each, except a keyword that
 * is `private` or has a person's name (any of `names`, case and Unicode form ignored) as its leaf
 * or as any level of its path, and any keyword filed under a `People` parent. A hierarchy that
 * names a person never leaks its other levels as tags. A keyword that only says another one twice is
 * the mark of a cover (`doubledTags`), not a tag.
 */
export function stripTags(keywords: readonly string[], names: readonly string[]): string[] {
  const hidden = new Set([PRIVATE_KEYWORD, ...names.map(normalizeName)]);
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const keyword of keywords) {
    const levels = keywordLevels(keyword);
    const leaf = levels.at(-1);
    if (leaf === undefined || isUnderPeopleParent(keyword)) continue;
    if (levels.some((level) => hidden.has(normalizeName(level)))) continue;
    const key = normalizeName(leaf);
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(leaf);
  }
  return tags.filter((tag) => {
    const twice = saidTwice(tag);
    return twice === null || !seen.has(twice);
  });
}

/** The tag that `keyword` says twice: "street" for "street street", null for anything else. */
function saidTwice(keyword: string): string | null {
  const words = normalizeName(keyword).split(/\s+/);
  const half = words.length / 2;
  const first = words.slice(0, half).join(" ");
  return Number.isInteger(half) && first === words.slice(half).join(" ") ? first : null;
}

/**
 * The tags of `tags` that the photo names twice, which makes it their cover: the keyword is listed
 * twice in one field, or a second keyword says it twice ("street" and "street street"; Lightroom
 * itself never writes the same keyword twice). Several fields that each hold a keyword once are the
 * normal case and mean nothing.
 */
export function doubledTags(raw: RawExif, tags: readonly string[]): string[] {
  const doubled = new Set<string>();
  for (const field of [raw.xmpSubject, raw.iptcKeywords, raw.weightedFlatSubject, raw.hierarchicalSubject]) {
    const seen = new Set<string>();
    for (const keyword of toItems(field)) {
      const leaf = normalizeName(keywordLeaf(keyword));
      const path = keywordLevels(keyword).map(normalizeName).join(PATH_SEPARATOR);
      if (seen.has(path)) doubled.add(leaf);
      seen.add(path);
      const twice = saidTwice(leaf);
      if (twice !== null) doubled.add(twice);
    }
  }
  return tags.filter((tag) => doubled.has(normalizeName(tag)));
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
  // Person names are also keywords in Lightroom's output: they never become tags.
  const tags = stripTags(facts.keywords, facts.names);
  const coverTags = doubledTags(raw, tags);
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
    tags,
    coverTags: coverTags.length === 0 ? undefined : coverTags,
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
