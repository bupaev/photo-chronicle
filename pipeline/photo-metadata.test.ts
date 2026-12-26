import { describe, expect, it } from "vitest";
import {
  doubledTags,
  extractFacts,
  firstList,
  firstString,
  formatShutter,
  mapGps,
  mapMetadata,
  parseExifDateTime,
  resolveCaptureTime,
  stripTags,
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

describe("doubledTags", () => {
  const cover = (raw: RawExif) => {
    const facts = extractFacts(raw);
    const tags = stripTags(facts.keywords, facts.names);
    return { tags, cover: doubledTags(raw, tags) };
  };

  it("finds a keyword listed twice in one field, whatever its case", () => {
    expect(cover({ xmpSubject: ["street", "Berlin", "Street"] })).toEqual({
      tags: ["street", "Berlin"],
      cover: ["street"],
    });
  });

  it("ignores a keyword that several fields hold once each", () => {
    const keywords = ["street", "berlin"];
    expect(cover({ xmpSubject: keywords, iptcKeywords: keywords, weightedFlatSubject: keywords }).cover).toEqual([]);
  });

  it("takes a second keyword that says the first twice as the mark, not as a tag", () => {
    expect(cover({ xmpSubject: ["Night walk", "night walk night walk", "Berlin"] })).toEqual({
      tags: ["Night walk", "Berlin"],
      cover: ["Night walk"],
    });
  });

  it("keeps a real tag that repeats a word", () => {
    expect(cover({ xmpSubject: ["Bora Bora", "sea"] })).toEqual({ tags: ["Bora Bora", "sea"], cover: [] });
  });

  it("never marks a person", () => {
    expect(cover({ xmpSubject: ["Ada Testova", "Ada Testova", "sea"], personInImage: ["Ada Testova"] })).toEqual({
      tags: ["sea"],
      cover: [],
    });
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
      coverTags: ["berlin"],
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

describe("people and privacy facts", () => {
  const ADA = "Ada Testova";

  it("reads person names from PersonInImage and from face regions", () => {
    const facts = extractFacts({
      personInImage: [ADA],
      regions: [
        { name: "ada testova", type: "Face", x: 0.5, y: 0.5, w: 0.2, h: 0.4 },
        { name: "Boris Primerov", type: "Face", x: 0.3, y: 0.3, w: 0.1, h: 0.1 },
        { name: "Rex", type: "Pet", x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
      ],
    });
    expect(facts.names).toEqual([ADA, "Boris Primerov"]);
  });

  it("converts the MWG centre point to the top-left corner", () => {
    const { faces } = extractFacts({
      regions: [{ name: ADA, type: "Face", x: 0.5, y: 0.5, w: 0.2, h: 0.4 }],
    });
    expect(faces).toEqual([{ name: ADA, x: 0.4, y: 0.3, w: 0.2, h: 0.4 }]);
    const edge = extractFacts({ regions: [{ type: "Face", x: 0.01, y: 0.99, w: 0.2, h: 0.2 }] });
    expect(edge.faces[0]).toEqual({ x: 0, y: 0.89, w: 0.2, h: 0.2 });
  });

  it("keeps a face region without a name as a face but adds no person", () => {
    const facts = extractFacts({ regions: [{ type: "Face", x: 0.5, y: 0.5, w: 0.1, h: 0.1 }] });
    expect(facts.names).toEqual([]);
    expect(facts.faces).toEqual([{ x: 0.45, y: 0.45, w: 0.1, h: 0.1 }]);
    expect(extractFacts({ regions: [{ name: "  ", type: "Face" }] }).names).toEqual([]);
    expect(extractFacts({ regions: [{ type: "Focus", x: 0.5, y: 0.5, w: 0.1, h: 0.1 }] }).faces).toEqual([]);
  });

  it("finds the keyword private in any keyword list, ignoring case", () => {
    expect(extractFacts({ xmpSubject: ["street", "Private"] }).privateKeyword).toBe(true);
    expect(extractFacts({ iptcKeywords: ["PRIVATE"] }).privateKeyword).toBe(true);
    expect(extractFacts({ weightedFlatSubject: ["private"] }).privateKeyword).toBe(true);
    expect(extractFacts({ xmpSubject: ["privateer", "street"] }).privateKeyword).toBe(false);
  });

  it("keeps person names and the keyword private out of the tags", () => {
    const mapped = mapMetadata(
      {
        dateTimeOriginal: "2026:09:10 14:30:12",
        personInImage: [ADA],
        xmpSubject: ["street", "ADA TESTOVA", "private", "berlin"],
        iptcKeywords: ["street", ADA, "private", "berlin"],
      },
      FILE,
    );
    expect(mapped?.metadata.tags).toEqual(["street", "berlin"]);
    expect(mapped?.facts.keywords).toEqual(["street", "ADA TESTOVA", "private", "berlin"]);
  });

  it("reads the keyword private from the hierarchical subject too, at any level, in any case", () => {
    expect(extractFacts({ hierarchicalSubject: ["Places|Berlin", "Status|Private"] }).privateKeyword).toBe(true);
    expect(extractFacts({ hierarchicalSubject: ["PRIVATE|Family"] }).privateKeyword).toBe(true);
    expect(extractFacts({ hierarchicalSubject: ["Places|Privateer"] }).privateKeyword).toBe(false);
    expect(extractFacts({ hierarchicalSubject: ["Places| private "] }).privateKeyword).toBe(true);
  });

  it("builds the keywords from the normalised union of every keyword field", () => {
    const facts = extractFacts({
      xmpSubject: ["Street"],
      iptcKeywords: ["street", "Park"],
      weightedFlatSubject: ["PARK", "Berlin"],
      hierarchicalSubject: ["Places|Europe|Berlin", "Places|europe|berlin", "People|Ada Testova"],
    });
    expect(facts.keywords).toEqual(["Street", "Park", "Berlin", "Places|Europe|Berlin", "People|Ada Testova"]);
  });

  it("counts a person named only by a People keyword, like PersonInImage", () => {
    const facts = extractFacts({
      personInImage: ["Ada Testova"],
      hierarchicalSubject: ["People|Boris Primerov", "people|ada  testova", "Places|Europe|Berlin"],
    });
    expect(facts.names).toEqual(["Ada Testova", "Boris Primerov"]);
    expect(extractFacts({ hierarchicalSubject: ["Places|Berlin", "People"] }).names).toEqual([]);
  });

  it("publishes the leaf of each keyword and strips person and private keywords by leaf or by path", () => {
    const keywords = ["street", "People|Ada Testova", "Who|ada  testova|Trip", "Status|Private", "Places|Europe|Berlin", "BERLIN"];
    expect(stripTags(keywords, ["Ada Testova"])).toEqual(["street", "Berlin"]);
  });

  it("derives the private check and the published tags from the same set", () => {
    const mapped = mapMetadata(
      {
        dateTimeOriginal: "2026:09:10 14:30:12",
        xmpSubject: ["street"],
        hierarchicalSubject: ["Status|Private", "People|Ada Testova", "Places|Berlin"],
      },
      FILE,
    );
    expect(mapped?.facts.privateKeyword).toBe(true);
    expect(mapped?.metadata.tags).toEqual(["street", "Berlin"]);
  });

  it("flags a RegionInfo that could not be read", () => {
    expect(extractFacts({ regionsUnreadable: true }).regionsUnreadable).toBe(true);
    expect(extractFacts({}).regionsUnreadable).toBe(false);
  });

  it("strips names in any Unicode form, and the registry's names too", () => {
    expect(stripTags(["Zoë", "park"], ["Zoë"])).toEqual(["park"]);
    expect(stripTags(["Цветана Пример", "park"], ["цветана  пример"])).toEqual(["park"]);
  });
});
