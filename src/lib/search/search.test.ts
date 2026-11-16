import { describe, expect, it } from "vitest";
import type { Photo } from "@/lib/schema";
import { countTags, filterEntries } from "./match";
import { normalizeText, queryWords, tagKey } from "./normalize";
import { parseQuery, serializeQuery, tagSearchHref } from "./query";
import { decodeRecord, decodeRecords, searchText, toSearchRecord } from "./records";

const photo: Photo = {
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
    expect(parseQuery("?q=night%20bar&tags=bar,evening")).toEqual({
      text: "night bar",
      tags: ["bar", "evening"],
    });
  });

  it("accepts plus signs, a missing question mark and unknown parameters", () => {
    expect(parseQuery("x=1&q=a+b")).toEqual({ text: "a b", tags: [] });
  });

  it("drops duplicate and empty tags and lowercases them", () => {
    expect(parseQuery("?tags=Bar,,bar,Evening")).toEqual({
      text: "",
      tags: ["bar", "evening"],
    });
  });

  it("keeps a tag with an encoded comma in one piece", () => {
    expect(parseQuery("?tags=a%2Cb,c").tags).toEqual(["a,b", "c"]);
  });

  it("survives a malformed escape", () => {
    expect(parseQuery("?q=100%").text).toBe("100%");
  });

  it("returns the empty query for an empty string", () => {
    expect(parseQuery("")).toEqual({ text: "", tags: [] });
    expect(parseQuery("?q=%20")).toEqual({ text: "", tags: [] });
  });

  it("serialises, omitting empty parts", () => {
    expect(serializeQuery({ text: "", tags: [] })).toBe("");
    expect(serializeQuery({ text: "night bar", tags: [] })).toBe("?q=night%20bar");
    expect(serializeQuery({ text: "", tags: ["bar", "evening"] })).toBe(
      "?tags=bar,evening",
    );
    expect(serializeQuery({ text: "x", tags: ["bar"] })).toBe("?q=x&tags=bar");
  });

  it("round-trips awkward values", () => {
    const query = { text: "a&b=c ü", tags: ["a,b", "кафе"] };
    expect(parseQuery(serializeQuery(query))).toEqual(query);
  });

  it("builds a tag link", () => {
    expect(tagSearchHref("Night Bar")).toBe("/search/?tags=night%20bar");
  });
});

describe("search records", () => {
  it("builds the searchable text from every field", () => {
    expect(searchText(photo, "Rain in Lisbon")).toBe(
      "evening at the cafe friends laugh bar evening rain in lisbon berlin germany 20260910-dsc00454.jpg",
    );
  });

  it("round-trips through the compact record", () => {
    const record = toSearchRecord(photo, undefined);
    expect(record).toHaveLength(9);
    const entry = decodeRecord(JSON.parse(JSON.stringify(record)));
    expect(entry?.item.id).toBe(photo.id);
    expect(entry?.item.takenAt).toBe("2026-09-10T16:24");
    expect(entry?.tags).toEqual(["bar", "evening"]);
  });

  it("drops malformed records", () => {
    expect(decodeRecord(["x"])).toBeNull();
    expect(decodeRecords("nope")).toEqual([]);
    const good = toSearchRecord(photo, undefined);
    expect(decodeRecords([good, [...good.slice(0, 8), "no tags"]])).toHaveLength(1);
  });
});

describe("filtering", () => {
  const make = (id: string, text: string, tags: string[]) => {
    const entry = decodeRecord(toSearchRecord({ ...photo, id, tags }, undefined));
    if (!entry) throw new Error("bad record");
    return { ...entry, text: normalizeText(text) };
  };
  const entries = [
    make("a", "Evening at the Café Berlin", ["bar", "evening"]),
    make("b", "Morning in Zürich", ["evening"]),
    make("c", "Bar Berlin", ["bar"]),
  ];
  const ids = (text: string, tags: string[]) =>
    filterEntries(entries, { text, tags }).map((entry) => entry.item.id);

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
});

describe("countTags", () => {
  it("counts per photo, merges case, sorts by count then name", () => {
    expect(
      countTags([["Bar", "evening"], ["bar", "bar"], ["Cafe"], ["evening"], ["bar"]]),
    ).toEqual([
      { key: "bar", label: "Bar", count: 3 },
      { key: "evening", label: "evening", count: 2 },
      { key: "cafe", label: "Cafe", count: 1 },
    ]);
  });
});
