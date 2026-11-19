import { ExifDateTime, ExifTool } from "exiftool-vendored";
import type { RawExif, RawRegion, RawValue } from "./photo-metadata.ts";

type TagRecord = Record<string, unknown>;

function toRawValue(value: unknown): RawValue {
  if (typeof value === "string" || typeof value === "number") return value;
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (value instanceof ExifDateTime) return value.rawValue ?? value.toString();
  if (value === null || value === undefined) return undefined;
  return String(value);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Whether `RegionInfo` is there but cannot be read as a list of regions (a string, a list, a region
 * that is not a record): the faces in the photo are then unknown, which the pipeline treats as
 * "needs review" rather than "no people". An absent `RegionInfo` is simply no regions.
 */
export function regionsUnreadable(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (!isRecord(value)) return true;
  const list: unknown = value["RegionList"];
  if (list === undefined) return false;
  const items = Array.isArray(list) ? list : [list];
  return items.some((item) => !isRecord(item));
}

/** The MWG regions (`RegionInfo.RegionList`), whether ExifTool gives a list or a single one. */
function toRegions(value: unknown): RawRegion[] {
  if (!isRecord(value)) return [];
  const list: unknown = value["RegionList"];
  const items = Array.isArray(list) ? list : list === undefined ? [] : [list];
  return items.flatMap((item): RawRegion[] => {
    if (!isRecord(item)) return [];
    const area = isRecord(item["Area"]) ? item["Area"] : {};
    const name = item["Name"];
    const type = item["Type"];
    const x = toNumber(area["X"]);
    const y = toNumber(area["Y"]);
    const w = toNumber(area["W"]);
    const h = toNumber(area["H"]);
    return [
      {
        ...(typeof name === "string" ? { name } : name === undefined ? {} : { name: String(name) }),
        ...(typeof type === "string" ? { type } : {}),
        ...(x === undefined ? {} : { x }),
        ...(y === undefined ? {} : { y }),
        ...(w === undefined ? {} : { w }),
        ...(h === undefined ? {} : { h }),
      },
    ];
  });
}

/** Picks the tags the index needs out of ExifTool's merged tag record. */
function toRawExif(tags: TagRecord): RawExif {
  const get = (name: string) => toRawValue(tags[name]);
  return {
    xmpTitle: get("Title"),
    iptcObjectName: get("ObjectName"),
    xmpDescription: get("Description"),
    iptcCaptionAbstract: get("Caption-Abstract"),
    exifImageDescription: get("ImageDescription"),
    xmpAltText: get("AltTextAccessibility"),
    xmpSubject: get("Subject"),
    iptcKeywords: get("Keywords"),
    weightedFlatSubject: get("WeightedFlatSubject"),
    hierarchicalSubject: get("HierarchicalSubject"),
    personInImage: get("PersonInImage"),
    regions: toRegions(tags["RegionInfo"]),
    regionsUnreadable: regionsUnreadable(tags["RegionInfo"]),
    artist: get("Artist") ?? get("Creator"),
    copyright: get("Copyright") ?? get("Rights") ?? get("CopyrightNotice"),
    dateTimeOriginal: get("DateTimeOriginal"),
    createDate: get("CreateDate"),
    creationDate: get("CreationDate"),
    offsetTimeOriginal: get("OffsetTimeOriginal"),
    offsetTimeDigitized: get("OffsetTimeDigitized"),
    make: get("Make"),
    model: get("Model"),
    lensModel: get("LensModel"),
    focalLength: get("FocalLength"),
    focalLength35: get("FocalLengthIn35mmFormat"),
    fNumber: get("FNumber"),
    exposureTime: get("ExposureTime"),
    iso: get("ISO"),
    gpsLatitude: get("GPSLatitude"),
    gpsLongitude: get("GPSLongitude"),
    gpsLatitudeRef: get("GPSLatitudeRef"),
    gpsLongitudeRef: get("GPSLongitudeRef"),
    sublocation: get("Sub-location") ?? get("Sublocation"),
    xmpLocation: get("Location"),
    city: get("City"),
    state: get("State"),
    iptcProvinceState: get("Province-State"),
    country: get("Country"),
    iptcCountryName: get("Country-PrimaryLocationName"),
  };
}

export type ExifReader = {
  read: (file: string) => Promise<RawExif>;
  close: () => Promise<void>;
};

/** One ExifTool process pool per pipeline run; callers must `close()` it. */
export function createExifReader(): ExifReader {
  const exiftool = new ExifTool({ taskTimeoutMillis: 60_000 });
  return {
    read: async (file) => toRawExif({ ...(await exiftool.read(file)) }),
    close: async () => {
      await exiftool.end();
    },
  };
}
