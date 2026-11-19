import { describe, expect, it } from "vitest";
import type { Photo } from "@/lib/schema";
import { filterEntries } from "./match";
import { normalizeText, queryWords, tagKey } from "./normalize";
import {
  EMPTY_QUERY,
  facetSearchHref,
  isEmptyQuery,
  parseQuery,
  searchHref,
  serializeQuery,
  tagSearchHref,
  type SearchQuery,
} from "./query";
import {
  decodeRecord,
  decodeRecords,
  SEARCH_FIELDS,
  SEARCH_RECORD_LENGTH,
} from "./records";
import { searchText, toSearchRecord } from "@/lib/build/search-record";
import { cameraLabel } from "@/lib/photo/format";

const q = (partial: Partial<SearchQuery>): SearchQuery => ({
  ...EMPTY_QUERY,
  ...partial,
});

const photo: Photo = {
  kind: "photo",
  id: "20260910-dsc00454",
  file: "20260910 - Rain in Lisbon/20260910-DSC00454.jpg",
  albumId: null,
  width: 4096,
  height: 2731,
  aspectRatio: 1.5,
  takenAt: "2026-09-10T16:24:10",
  utcOffset: "+02:00",
  title: "Evening at the Café",
  description: "Friends laugh",
  tags: ["Bar", "evening"],
  location: { city: "Berlin", country: "Germany" },
  camera: { make: "SONY", model: "ILCE-7CM2" },
  lens: "FE 35mm F1.8",
  people: [],
  visibility: "public",
  visibilityReasons: [],
  thumbhash: "YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw==",
  sourceHash: "a".repeat(64),
  variants: {
    avif: [
      {
        width: 400,
        height: 267,
        path: "2026/20260910-dsc00454.w400.3f9a1c72.avif",
        bytes: 1,
      },
    ],
    jpeg: {
      width: 2048,
      height: 1365,
      path: "2026/20260910-dsc00454.w2048.3f9a1c72.jpg",
      bytes: 1,
    },
  },
  download: { width: 4096, height: 2731, path: "2026/20260910-dsc00454.full.3f9a1c72.jpg", bytes: 1 },
};

describe("normalizeText", () => {
  it("lowercases, strips diacritics and collapses spaces", () => {
    expect(normalizeText("  Café   ÉLAN ")).toBe("cafe elan");
    expect(normalizeText("Zürich")).toBe("zurich");
  });

  it("keeps Cyrillic letters (folding й and ё)", () => {
    expect(normalizeText("Берлин")).toBe("берлин");
    expect(normalizeText("Ёж")).toBe("еж");
  });

  it("returns an empty string for blank input", () => {
    expect(normalizeText("   ")).toBe("");
    expect(queryWords("  ")).toEqual([]);
  });

  it("splits words", () => {
    expect(queryWords("Bar  EVENING")).toEqual(["bar", "evening"]);
  });

  it("keys tags by lower case", () => {
    expect(tagKey(" Bar ")).toBe("bar");
  });
});

describe("query string", () => {
  it("parses text and tags", () => {
    expect(parseQuery("?q=night%20bar&tags=bar,evening")).toEqual(
      q({ text: "night bar", tags: ["bar", "evening"] }),
    );
  });

  it("accepts plus signs, a missing question mark and unknown parameters", () => {
    expect(parseQuery("x=1&q=a+b")).toEqual(q({ text: "a b" }));
  });

  it("drops duplicate and empty tags and lowercases them", () => {
    expect(parseQuery("?tags=Bar,,bar,Evening")).toEqual(q({ tags: ["bar", "evening"] }));
  });

  it("keeps a tag with an encoded comma in one piece", () => {
    expect(parseQuery("?tags=a%2Cb,c").tags).toEqual(["a,b", "c"]);
  });

  it("survives a malformed escape", () => {
    expect(parseQuery("?q=100%").text).toBe("100%");
  });

  it("returns the empty query for an empty string", () => {
    expect(parseQuery("")).toEqual(EMPTY_QUERY);
    expect(parseQuery("?q=%20")).toEqual(EMPTY_QUERY);
    expect(isEmptyQuery(EMPTY_QUERY)).toBe(true);
    expect(isEmptyQuery(q({ lens: "x" }))).toBe(false);
  });

  it("parses year, month and the facets", () => {
    expect(
      parseQuery(
        "?year=2026&month=9&country=Germany&city=Berlin&camera=ILCE-7CM2&lens=FE+35mm",
      ),
    ).toEqual(
      q({
        year: 2026,
        month: 9,
        country: "Germany",
        city: "Berlin",
        camera: "ILCE-7CM2",
        lens: "FE 35mm",
      }),
    );
  });

  it("ignores a month without a year and out-of-range numbers", () => {
    expect(parseQuery("?month=9")).toEqual(EMPTY_QUERY);
    expect(parseQuery("?year=2026&month=13")).toEqual(q({ year: 2026 }));
    expect(parseQuery("?year=26&month=0")).toEqual(EMPTY_QUERY);
    expect(parseQuery("?year=abc")).toEqual(EMPTY_QUERY);
    expect(parseQuery("?country=%20&bogus=1")).toEqual(EMPTY_QUERY);
  });

  it("serialises, omitting empty parts", () => {
    expect(serializeQuery(EMPTY_QUERY)).toBe("");
    expect(serializeQuery(q({ text: "night bar" }))).toBe("?q=night%20bar");
    expect(serializeQuery(q({ tags: ["bar", "evening"] }))).toBe("?tags=bar,evening");
    expect(serializeQuery(q({ text: "x", tags: ["bar"] }))).toBe("?q=x&tags=bar");
  });

  it("serialises year, month and facets, dropping a month without a year", () => {
    expect(serializeQuery(q({ year: 2026, month: 9, city: "Berlin" }))).toBe(
      "?year=2026&month=9&city=Berlin",
    );
    expect(serializeQuery(q({ month: 9 }))).toBe("");
    expect(serializeQuery(q({ camera: "A B", lens: "  " }))).toBe("?camera=A%20B");
  });

  it("round-trips awkward values", () => {
    const query = q({
      text: "a&b=c ü",
      tags: ["a,b", "кафе"],
      year: 2025,
      month: 12,
      country: "Россия",
      lens: "50 mm f/1.4 & co",
    });
    expect(parseQuery(serializeQuery(query))).toEqual(query);
  });

  it("builds a tag link", () => {
    expect(tagSearchHref("Night Bar")).toBe("/search/?tags=night%20bar");
  });

  it("builds facet and general links", () => {
    expect(facetSearchHref("camera", "ILCE-7CM2")).toBe("/search/?camera=ILCE-7CM2");
    expect(searchHref({ year: 2026, month: 9 })).toBe("/search/?year=2026&month=9");
    expect(searchHref({})).toBe("/search/");
  });
});

describe("search records", () => {
  it("builds the searchable text from every field", () => {
    expect(searchText(photo, "Rain in Lisbon")).toBe(
      "evening at the cafe friends laugh bar evening rain in lisbon berlin germany 20260910-dsc00454.jpg",
    );
  });

  it("keeps the wire order: the grid tuple, then the search fields", () => {
    expect([...SEARCH_FIELDS]).toEqual([
      "text",
      "tags",
      "title",
      "country",
      "city",
      "camera",
      "lens",
    ]);
    expect(SEARCH_RECORD_LENGTH).toBe(16);
    const record = toSearchRecord(photo, "Rain in Lisbon");
    expect(record.slice(0, 9)).toEqual([
      "20260910-dsc00454",
      4096,
      2731,
      "3f9a1c72",
      expect.stringMatching(/^[0-9a-f]{6}$/),
      "2026-09-10T16:24",
      "Evening at the Café",
      "",
      0,
    ]);
    expect(record.slice(9)).toEqual([
      searchText(photo, "Rain in Lisbon"),
      ["Bar", "evening"],
      "Evening at the Café",
      "Germany",
      "Berlin",
      "ILCE-7CM2",
      "FE 35mm F1.8",
    ]);
  });

  it("still decodes a record of the previous release, whose tuple has no duration", () => {
    const legacy = toSearchRecord(photo, undefined);
    legacy.splice(8, 1);
    expect(legacy).toHaveLength(15);
    expect(decodeRecord(JSON.parse(JSON.stringify(legacy)))?.item).toEqual(
      decodeRecord(toSearchRecord(photo, undefined))?.item,
    );
    expect(decodeRecord(legacy.slice(0, 14))).toBeNull();
  });

  it("round-trips through the compact record", () => {
    const record = toSearchRecord(photo, undefined);
    expect(record).toHaveLength(16);
    const entry = decodeRecord(JSON.parse(JSON.stringify(record)));
    expect(entry?.item.id).toBe(photo.id);
    expect(entry?.item.takenAt).toBe("2026-09-10T16:24");
    expect(entry?.tags).toEqual(["bar", "evening"]);
    expect(entry).toMatchObject({
      title: "Evening at the Café",
      country: "Germany",
      city: "Berlin",
      camera: "ILCE-7CM2",
      lens: "FE 35mm F1.8",
    });
  });

  it("uses empty strings for missing facets and falls back to the make", () => {
    const bare = decodeRecord(
      toSearchRecord(
        {
          ...photo,
          title: undefined,
          location: undefined,
          lens: undefined,
          camera: { make: "SONY" },
        },
        undefined,
      ),
    );
    expect(bare).toMatchObject({
      title: "",
      country: "",
      city: "",
      camera: "SONY",
      lens: "",
    });
    expect(cameraLabel(undefined)).toBe("");
  });

  it("drops malformed records", () => {
    expect(decodeRecord(["x"])).toBeNull();
    const good = toSearchRecord(photo, undefined);
    expect(
      decodeRecords([good, [...good.slice(0, 8), "no tags"], [...good.slice(0, 13)]]),
    ).toHaveLength(1);
  });

  it("treats a file that is not a list, or decodes to nothing, as an error", () => {
    expect(() => decodeRecords("nope")).toThrow();
    expect(() => decodeRecords([["x"], 5])).toThrow();
    expect(decodeRecords([])).toEqual([]);
  });
});

describe("filtering", () => {
  const make = (
    id: string,
    text: string,
    tags: string[],
    overrides: Partial<Photo> = {},
  ) => {
    const entry = decodeRecord(
      toSearchRecord({ ...photo, id, tags, ...overrides } as Photo, undefined),
    );
    if (!entry) throw new Error("bad record");
    return { ...entry, text: normalizeText(text) };
  };
  const entries = [
    make("a", "Evening at the Café Berlin", ["bar", "evening"]),
    make("b", "Morning in Zürich", ["evening"], {
      takenAt: "2025-03-02T08:00:00",
      location: { city: "Zürich", country: "Switzerland" },
      camera: { model: "X100V" },
      lens: undefined,
    }),
    make("c", "Bar Berlin", ["bar"], { takenAt: "2026-10-01T20:00:00" }),
  ];
  const ids = (text: string, tags: string[], rest: Partial<SearchQuery> = {}) =>
    filterEntries(entries, q({ text, tags, ...rest })).map((entry) => entry.item.id);

  it("returns everything for an empty query", () => {
    expect(ids("", [])).toEqual(["a", "b", "c"]);
  });

  it("matches case- and diacritics-insensitively", () => {
    expect(ids("CAFE", [])).toEqual(["a"]);
    expect(ids("zurich", [])).toEqual(["b"]);
  });

  it("requires every word", () => {
    expect(ids("berlin bar", [])).toEqual(["c"]);
    expect(ids("berlin", [])).toEqual(["a", "c"]);
    expect(ids("berlin tokyo", [])).toEqual([]);
  });

  it("requires every tag", () => {
    expect(ids("", ["bar"])).toEqual(["a", "c"]);
    expect(ids("", ["bar", "evening"])).toEqual(["a"]);
    expect(ids("", ["Bar"])).toEqual(["a", "c"]);
  });

  it("combines text and tags", () => {
    expect(ids("berlin", ["evening"])).toEqual(["a"]);
  });

  it("filters by year and by month within the year", () => {
    expect(ids("", [], { year: 2026 })).toEqual(["a", "c"]);
    expect(ids("", [], { year: 2026, month: 9 })).toEqual(["a"]);
    expect(ids("", [], { year: 2025, month: 9 })).toEqual([]);
  });

  it("filters by facets, ignoring case and diacritics", () => {
    expect(ids("", [], { country: "germany" })).toEqual(["a", "c"]);
    expect(ids("", [], { city: "ZURICH" })).toEqual(["b"]);
    expect(ids("", [], { camera: "ilce-7cm2" })).toEqual(["a", "c"]);
    expect(ids("", [], { lens: "fe 35mm f1.8" })).toEqual(["a", "c"]);
  });

  it("combines every kind of filter with AND", () => {
    expect(ids("berlin", ["evening"], { year: 2026, city: "Berlin" })).toEqual(["a"]);
    expect(ids("", ["bar"], { year: 2025 })).toEqual([]);
  });
});
