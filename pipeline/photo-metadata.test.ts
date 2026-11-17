import { describe, expect, it } from "vitest";
import {
  firstList,
  firstString,
  formatShutter,
  mapGps,
  mapMetadata,
  parseExifDateTime,
  resolveCaptureTime,
} from "./photo-metadata.ts";
import type { RawExif } from "./photo-metadata.ts";

const FILE = "20260910-DSC00012.jpg";

describe("firstString / firstList", () => {
  it("trims, skips empty values and respects priority", () => {
    expect(firstString("  ", undefined, " Hello ", "x")).toBe("Hello");
    expect(firstString(undefined, "")).toBeUndefined();
  });

  it("stringifies numbers", () => {
    expect(firstString(2026)).toBe("2026");
  });

  it("de-duplicates tags preserving order and drops empty ones", () => {
    expect(firstList(["berlin", " street ", "berlin", "", "Berlin"])).toEqual([
      "berlin",
      "street",
      "Berlin",
    ]);
  });

  it("accepts a single string and falls back to the next source", () => {
    expect(firstList(undefined, "solo")).toEqual(["solo"]);
    expect(firstList([], ["a"])).toEqual(["a"]);
    expect(firstList(undefined)).toEqual([]);
  });
});

describe("parseExifDateTime", () => {
  it("parses a date with sub-seconds and offset", () => {
    expect(parseExifDateTime("2026:09:10 14:30:12.433+01:00")).toEqual({
      takenAt: "2026-09-10T14:30:12",
      utcOffset: "+01:00",
    });
  });

  it("parses a date without offset", () => {
    expect(parseExifDateTime("2026:09:10 14:30:12")).toEqual({
      takenAt: "2026-09-10T14:30:12",
      utcOffset: null,
    });
  });

  it("understands Z and compact offsets", () => {
    expect(parseExifDateTime("2026-09-10T14:30:12Z")?.utcOffset).toBe("+00:00");
    expect(parseExifDateTime("2026:09:10 14:30:12-0530")?.utcOffset).toBe("-05:30");
  });

  it("rejects garbage and zero dates", () => {
    expect(parseExifDateTime("not a date")).toBeNull();
    expect(parseExifDateTime("0000:00:00 00:00:00")).toBeNull();
    expect(parseExifDateTime(undefined)).toBeNull();
  });
});

describe("resolveCaptureTime", () => {
  it("prefers DateTimeOriginal with OffsetTimeOriginal", () => {
    const result = resolveCaptureTime(
      {
        dateTimeOriginal: "2026:09:10 14:31:53",
        createDate: "2026:09:18 10:00:00",
        offsetTimeOriginal: "+02:00",
      },
      FILE,
    );
    expect(result?.time).toEqual({ takenAt: "2026-09-10T14:31:53", utcOffset: "+02:00" });
    expect(result?.warning).toBeUndefined();
  });

  it("falls back to CreateDate", () => {
    const result = resolveCaptureTime({ createDate: "2026:09:18 10:00:00" }, FILE);
    expect(result?.time.takenAt).toBe("2026-09-18T10:00:00");
    expect(result?.warning).toBeUndefined();
  });

  it("falls back to the file name date with a warning", () => {
    const result = resolveCaptureTime({}, FILE);
    expect(result?.time).toEqual({ takenAt: "2026-09-10T00:00:00", utcOffset: null });
    expect(result?.warning).toContain(FILE);
  });

  it("returns null when nothing yields a date", () => {
    expect(resolveCaptureTime({}, "DSC00012.jpg")).toBeNull();
  });
});

describe("mapGps", () => {
  it("keeps positive coordinates for N/E", () => {
    expect(
      mapGps({
        gpsLatitude: 52.52,
        gpsLatitudeRef: "N",
        gpsLongitude: 13.41,
        gpsLongitudeRef: "E",
      }),
    ).toEqual({ lat: 52.52, lon: 13.41 });
  });

  it("negates for S and W when the value is unsigned", () => {
    expect(
      mapGps({
        gpsLatitude: 33.9,
        gpsLatitudeRef: "S",
        gpsLongitude: 18.4,
        gpsLongitudeRef: "West",
      }),
    ).toEqual({ lat: -33.9, lon: -18.4 });
  });

  it("does not negate twice for already signed values", () => {
    expect(
      mapGps({
        gpsLatitude: -33.9,
        gpsLatitudeRef: "S",
        gpsLongitude: -18.4,
        gpsLongitudeRef: "W",
      }),
    ).toEqual({ lat: -33.9, lon: -18.4 });
  });

  it("accepts numeric strings", () => {
    expect(mapGps({ gpsLatitude: "52.5", gpsLongitude: "13.4" })).toEqual({
      lat: 52.5,
      lon: 13.4,
    });
  });

  it("drops incomplete or out-of-range positions", () => {
    expect(mapGps({ gpsLatitude: 52.5 })).toBeUndefined();
    expect(mapGps({ gpsLatitude: 91, gpsLongitude: 13 })).toBeUndefined();
    expect(mapGps({ gpsLatitude: "52 deg", gpsLongitude: "x" })).toBeUndefined();
  });
});

describe("formatShutter", () => {
  it("passes fractions through", () => {
    expect(formatShutter("1/60")).toBe("1/60");
  });

  it("formats numeric exposure times", () => {
    expect(formatShutter(0.016666666)).toBe("1/60");
    expect(formatShutter(2)).toBe("2");
    expect(formatShutter(0.3)).toBe("0.3");
  });

  it("ignores invalid values", () => {
    expect(formatShutter(0)).toBeUndefined();
    expect(formatShutter("abc")).toBeUndefined();
  });
});

describe("mapMetadata", () => {
  const full: RawExif = {
    xmpTitle: " Grey day ",
    iptcObjectName: "Ignored",
    iptcCaptionAbstract: "Caption from IPTC",
    exifImageDescription: "Ignored",
    xmpAltText: "A grey street",
    xmpSubject: ["berlin", "berlin", " ", "street"],
    dateTimeOriginal: "2026:09:10 14:31:53",
    offsetTimeOriginal: "+01:00",
    make: "SONY",
    model: "ILCE-7CM2",
    lensModel: "FE 20-70mm F4 G",
    focalLength: "58.0 mm",
    focalLength35: "58 mm",
    fNumber: 9,
    exposureTime: "1/60",
    iso: 2000,
    gpsLatitude: 52.520833,
    gpsLongitude: 13.409408,
    city: "Berlin",
    country: "Germany",
  };

  it("maps every field per the mapping table", () => {
    const result = mapMetadata(full, FILE);
    expect(result?.warnings).toEqual([]);
    expect(result?.metadata).toEqual({
      takenAt: "2026-09-10T14:31:53",
      utcOffset: "+01:00",
      title: "Grey day",
      description: "Caption from IPTC",
      alt: "A grey street",
      tags: ["berlin", "street"],
      camera: { make: "SONY", model: "ILCE-7CM2" },
      lens: "FE 20-70mm F4 G",
      exposure: {
        focalLength: 58,
        focalLength35: 58,
        aperture: 9,
        shutter: "1/60",
        iso: 2000,
      },
      gps: { lat: 52.520833, lon: 13.409408 },
      location: { city: "Berlin", country: "Germany" },
    });
  });

  it("omits absent optional fields and keeps tags empty", () => {
    const result = mapMetadata({ dateTimeOriginal: "2026:09:10 14:31:53" }, FILE);
    expect(result?.metadata).toEqual({
      takenAt: "2026-09-10T14:31:53",
      utcOffset: null,
      tags: [],
    });
    expect(Object.keys(result?.metadata ?? {})).not.toContain("title");
  });

  it("falls back from XMP title to IPTC object name", () => {
    const result = mapMetadata(
      { ...full, xmpTitle: "  ", iptcObjectName: "From IPTC" },
      FILE,
    );
    expect(result?.metadata.title).toBe("From IPTC");
  });

  it("falls back to XMP location, IPTC province and IPTC country", () => {
    const result = mapMetadata(
      {
        ...full,
        city: undefined,
        country: undefined,
        xmpLocation: "Tiergarten",
        iptcProvinceState: "Berlin",
        iptcCountryName: "Germany",
      },
      FILE,
    );
    expect(result?.metadata.location).toEqual({
      sublocation: "Tiergarten",
      state: "Berlin",
      country: "Germany",
    });
  });

  it("keeps Cyrillic and umlaut text", () => {
    const result = mapMetadata({ ...full, xmpTitle: "Зимний день", city: "Köln" }, FILE);
    expect(result?.metadata.title).toBe("Зимний день");
    expect(result?.metadata.location?.city).toBe("Köln");
  });

  it("warns on a date taken from the file name", () => {
    const result = mapMetadata({}, FILE);
    expect(result?.metadata.takenAt).toBe("2026-09-10T00:00:00");
    expect(result?.warnings).toHaveLength(1);
  });

  it("returns null without any date", () => {
    expect(mapMetadata({}, "nodate.jpg")).toBeNull();
  });
});
