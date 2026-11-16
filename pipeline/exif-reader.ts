import { ExifDateTime, ExifTool } from "exiftool-vendored";
import type { RawExif, RawValue } from "./metadata.ts";

type TagRecord = Record<string, unknown>;

function toRawValue(value: unknown): RawValue {
  if (typeof value === "string" || typeof value === "number") return value;
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (value instanceof ExifDateTime) return value.rawValue ?? value.toString();
  if (value === null || value === undefined) return undefined;
  return String(value);
}

/** Picks the tags the index needs out of ExifTool's merged tag record. */
export function toRawExif(tags: TagRecord): RawExif {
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
    dateTimeOriginal: get("DateTimeOriginal"),
    createDate: get("CreateDate"),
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
