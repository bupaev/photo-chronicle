import { describe, expect, it } from "vitest";
import * as en from "@/i18n/en";
import { RECENTS_KEY } from "@/lib/storage-keys";
import { isPreferenceName, preferenceDefinitions } from "@/lib/preferences-config";
import { describeQuery, queryChips, removeChip } from "@/lib/search/chips";
import { EMPTY_QUERY, type SearchQuery } from "@/lib/search/query";
import type { SearchEntry } from "@/lib/search/records";
import { normalizeText } from "@/lib/search/normalize";
import { decodeCollections } from "./collections";
import { buildFacets, facetsFor } from "./facets";
import {
  buildPalette,
  GROUP_LIMIT,
  paletteSummary,
  rowName,
  type PaletteGroupId,
  type PaletteInput,
} from "./items";
import { rankItems, rankLabel, wordScore } from "./rank";
import {
  addRecent,
  loadRecents,
  MAX_RECENTS,
  parseRecents,
  saveRecents,
} from "./recents";

function entry(
  id: string,
  takenAt: string,
  extra: Partial<SearchEntry> & { text?: string } = {},
): SearchEntry {
  return {
    item: {
      id,
      width: 300,
      height: 200,
      hash8: "abcdef01",
      color: "808080",
      takenAt,
      alt: "",
    },
    tags: [],
    title: "",
    country: "",
    city: "",
    camera: "",
    lens: "",
    ...extra,
    text: normalizeText(extra.text ?? `${extra.title ?? ""} ${id}`),
  };
}

const entries = [
  entry("p1", "2026-09-10T16:24", {
    title: "Lanterns at the bar",
    tags: ["bar", "evening"],
    country: "Germany",
    city: "Berlin",
    camera: "ILCE-7CM2",
    lens: "FE 35mm F1.8",
  }),
  entry("p2", "2026-09-02T10:00", {
    title: "Barbecue",
    tags: ["evening"],
    country: "Germany",
    city: "Berlin",
    camera: "ILCE-7CM2",
  }),
  entry("p3", "2025-03-02T08:00", {
    title: "",
    text: "morning in zürich",
    country: "Switzerland",
    city: "Zürich",
    camera: "X100V",
  }),
];

const input = (over: Partial<PaletteInput> = {}): PaletteInput => ({
  entries,
  collections: {
    albums: [{ id: "grey-2026-09-10", title: "Старый Берлин", count: 2 }],
    stories: [],
  },
  query: "",
  base: EMPTY_QUERY,
  changed: false,
  recents: [],
  settings: {
    theme: "system",
    preferences: { gridScale: "medium", gridGap: "3", dateGrouping: "on", infoPanel: "closed", rail: "full" },
  },
  expanded: new Set<PaletteGroupId>(),
  ...over,
});

const groupIds = (over?: Partial<PaletteInput>) =>
  buildPalette(input(over)).map((group) => group.id);
const labels = (id: PaletteGroupId, over?: Partial<PaletteInput>) =>
  buildPalette(input(over))
    .find((group) => group.id === id)
    ?.items.map((row) => row.label) ?? [];

describe("ranking", () => {
  it("scores starts above word starts above substrings", () => {
    expect(wordScore("bar", "bar berlin")).toBe(4);
    expect(wordScore("bar", "the bar")).toBe(3);
    expect(wordScore("bar", "barbecue")).toBe(4);
    expect(wordScore("bar", "embargo")).toBe(1);
    expect(wordScore("bar", "tokyo")).toBe(0);
  });

  it("requires every word and ignores case and diacritics", () => {
    expect(rankLabel("Zürich Hauptbahnhof", ["zurich", "haupt"])).toBe(7);
    expect(rankLabel("Zürich", ["zurich", "berlin"])).toBe(0);
    expect(rankLabel("anything", [])).toBe(1);
  });

  it("orders by score and keeps the original order for ties", () => {
    const items = ["embargo", "the bar", "bar", "barn"];
    expect(rankItems(items, ["bar"], (item) => item)).toEqual([
      "bar",
      "barn",
      "the bar",
      "embargo",
    ]);
  });
});

describe("facets", () => {
  it("counts per photo, merging spellings, sorted by count", () => {
    const facets = buildFacets(entries);
    expect(facets.years).toEqual([
      { value: "2026", count: 2 },
      { value: "2025", count: 1 },
    ]);
    expect(facets.months.map((month) => [month.year, month.month, month.count])).toEqual([
      [2026, 9, 2],
      [2025, 3, 1],
    ]);
    expect(facets.countries[0]).toEqual({ value: "Germany", count: 2 });
    expect(facets.tags[0]).toEqual({ value: "evening", count: 2 });
    expect(facets.lenses).toEqual([{ value: "FE 35mm F1.8", count: 1 }]);
  });
});

describe("facetsFor", () => {
  it("is built once per entry list and base query, whatever is typed", () => {
    const first = facetsFor(entries, EMPTY_QUERY);
    expect(first).toEqual(buildFacets(entries));
    expect(facetsFor(entries, { ...EMPTY_QUERY, text: "berlin" })).toBe(first);
  });

  it("follows the base query and the entry list", () => {
    const base = facetsFor(entries, EMPTY_QUERY);
    const narrowed = facetsFor(entries, { ...EMPTY_QUERY, year: 2025 });
    expect(narrowed).not.toBe(base);
    expect(narrowed.years).toEqual([{ value: "2025", count: 1 }]);
    expect(facetsFor([...entries], EMPTY_QUERY)).not.toBe(base);
  });
});

describe("palette items, empty query", () => {
  it("lists the groups in order, skipping empty ones", () => {
    expect(groupIds()).toEqual([
      "pages",
      "dates",
      "albums",
      "places",
      "tags",
      "cameras",
      "lenses",
      "settings",
    ]);
  });

  it("shows recents second, with a Clear row", () => {
    const recents = [{ label: "Tag: bar", href: "/search/?tags=bar" }];
    const groups = buildPalette(input({ recents }));
    expect(groups.map((group) => group.id).slice(0, 2)).toEqual(["pages", "recents"]);
    expect(groups[1]?.items.map((row) => row.label)).toEqual(["Tag: bar", "Clear"]);
  });

  it("links facet rows to the results page with counts", () => {
    const places = buildPalette(input()).find((group) => group.id === "places");
    expect(places?.items.find((row) => row.label === "Berlin")).toMatchObject({
      href: "/search/?city=Berlin",
      recent: { label: "City: Berlin" },
    });
    const dates = buildPalette(input()).find((group) => group.id === "dates");
    expect(dates?.items[0]?.href).toBe("/search/?year=2026");
  });

  it("links albums to their page", () => {
    const albums = buildPalette(input()).find((group) => group.id === "albums");
    expect(albums?.items[0]).toMatchObject({
      href: "/album/grey-2026-09-10/",
      count: 2,
    });
  });

  it("caps long groups and expands them in place", () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      entry(`m${index}`, "2026-01-01T00:00", { tags: [`tag${index}`] }),
    );
    const capped = buildPalette(input({ entries: many })).find((g) => g.id === "tags");
    expect(capped?.items).toHaveLength(GROUP_LIMIT + 1);
    expect(capped?.items.at(-1)?.label).toBe("Show all 9 tags");
    const open = buildPalette(input({ entries: many, expanded: new Set(["tags"]) })).find(
      (g) => g.id === "tags",
    );
    expect(open?.items).toHaveLength(9);
  });

  it("builds settings that reflect the current state", () => {
    const dark = labels("settings", {
      settings: {
        theme: "dark",
        preferences: { gridScale: "large", gridGap: "3", dateGrouping: "off", infoPanel: "closed", rail: "compact" },
      },
    });
    expect(dark).toEqual(
      expect.arrayContaining(["Theme: System", "Theme: Light", "Theme: Dark"]),
    );
    expect(dark).toContain("Turn date grouping on");
    expect(dark).toContain("Full sidebar");
    expect(labels("settings")).toContain("Compact sidebar");
    const settings = buildPalette(input()).find((group) => group.id === "settings");
    expect(settings?.items.filter((row) => row.current).map((row) => row.label)).toEqual([
      "Theme: System",
      "Grid scale: Medium",
    ]);
  });
});

describe("preference rows", () => {
  it("has dictionary labels for exactly the values of the preferences it lists", () => {
    const labelled: Record<string, { values: Record<string, string> } | undefined> =
      en.palette.settings.preferences;
    for (const [name, labels] of Object.entries(labelled)) {
      expect(isPreferenceName(name), name).toBe(true);
      if (!isPreferenceName(name) || !labels) continue;
      expect(Object.keys(labels.values).sort()).toEqual(
        [...preferenceDefinitions[name].values].sort(),
      );
    }
  });

  it("builds a row per value for a choice and one switching row for a two-state preference", () => {
    const ids = buildPalette(input())
      .find((group) => group.id === "settings")
      ?.items.map((row) => row.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "setting:gridScale:small",
        "setting:gridScale:medium",
        "setting:gridScale:large",
        "setting:dateGrouping",
        "setting:rail",
      ]),
    );
  });
});

describe("palette items, typing", () => {
  it("puts matching photos first, prefix matches before substrings", () => {
    const groups = buildPalette(input({ query: "bar" }));
    expect(groups[0]?.id).toBe("photos");
    const rows = groups[0]?.items ?? [];
    expect(rows.map((row) => row.id)).toEqual(["photo:p2", "photo:p1", "see-all"]);
    expect(rows.at(-1)?.label).toBe("See all 2 photos for “bar”");
    expect(rows.at(-1)?.href).toBe("/search/?q=bar");
    expect(rows[1]).toMatchObject({
      label: "Lanterns at the bar",
      detail: "10 September 2026",
    });
  });

  it("matches facet rows by prefix and ignores diacritics", () => {
    expect(labels("places", { query: "zur" })).toEqual(["Zürich"]);
    expect(labels("cameras", { query: "ilce" })).toEqual(["ILCE-7CM2"]);
    expect(labels("albums", { query: "берлин" })).toEqual(["Старый Берлин"]);
  });

  it("offers months only when a word starts a month name", () => {
    expect(labels("dates", { query: "sep" })).toEqual(["September 2026"]);
    expect(labels("dates", { query: "2026" })).toEqual(["2026"]);
    expect(labels("dates", { query: "sept 2026" })).toEqual(["September 2026"]);
  });

  it("finds settings by keyword", () => {
    expect(labels("settings", { query: "dark" })).toEqual(["Theme: Dark"]);
  });

  it("offers the keyboard shortcuts as a command with the key as a hint", () => {
    const rows = buildPalette(input()).find((group) => group.id === "settings")?.items;
    expect(rows?.find((row) => row.id === "setting:shortcuts")).toMatchObject({
      label: "Keyboard shortcuts",
      hint: "?",
      command: { type: "overlay", id: "shortcuts" },
    });
    expect(labels("settings", { query: "hotkeys" })).toEqual(["Keyboard shortcuts"]);
  });

  it("offers the settings panel as a command with the key as a hint", () => {
    const rows = buildPalette(input()).find((group) => group.id === "settings")?.items;
    expect(rows?.[0]).toMatchObject({
      id: "setting:open",
      label: "Settings",
      hint: "s",
      command: { type: "overlay", id: "settings" },
    });
  });

  it("offers the compact sidebar as a command with the key as a hint", () => {
    const rows = buildPalette(input()).find((group) => group.id === "settings")?.items;
    expect(rows?.find((row) => row.id === "setting:rail")).toMatchObject({
      label: "Compact sidebar",
      hint: "[",
      command: { type: "preference", name: "rail", value: "compact" },
    });
  });

  it("describes nothing found", () => {
    expect(buildPalette(input({ query: "qqqq" }))).toEqual([]);
    expect(paletteSummary([])).toBe("Nothing found");
  });

  it("counts results for the live region, without helper rows", () => {
    expect(paletteSummary(buildPalette(input({ query: "zur" })))).toBe("3 results");
  });

  it("refines the current search: facet counts and links keep the base", () => {
    const base: SearchQuery = { ...EMPTY_QUERY, year: 2026 };
    expect(labels("places", { base })).toEqual(["Germany", "Berlin"]);
    const places = buildPalette(input({ base, query: "berlin" })).find((g) => g.id === "places");
    expect(places?.items[0]?.href).toBe("/search/?year=2026&city=Berlin");
    expect(labels("photos", { base, query: "zur" })).toEqual([]);
  });

  it("does not offer what the current search already has", () => {
    const base: SearchQuery = {
      ...EMPTY_QUERY,
      tags: ["evening"],
      year: 2026,
      city: "Berlin",
    };
    expect(labels("tags", { base })).toEqual(["bar"]);
    expect(labels("dates", { base })).toEqual([]);
    expect(labels("places", { base })).toEqual(["Germany"]);
    const month = { ...EMPTY_QUERY, year: 2026, month: 9 };
    expect(labels("dates", { base: month, query: "sep" })).toEqual([]);
  });

  it("remembers a choice together with the search it refines", () => {
    const base: SearchQuery = { ...EMPTY_QUERY, tags: ["evening"] };
    const show = buildPalette(input({ base, changed: true }))[0]?.items[0];
    expect(show?.recent).toEqual({ label: "Tag: evening", href: "/search/?tags=evening" });
  });

  it("puts several tags together: a tag row adds to the search, the first row shows its photos", () => {
    const tag = buildPalette(input()).find((group) => group.id === "tags")?.items[0];
    expect(tag).toMatchObject({ label: "evening", count: 2, href: null, command: { type: "add-tag", tag: "evening" } });

    const base: SearchQuery = { ...EMPTY_QUERY, tags: ["evening"] };
    const [show, tags] = buildPalette(input({ base, changed: true }));
    expect(show?.items.map((row) => [row.label, row.href])).toEqual([["Show 2 photos", "/search/?tags=evening"]]);
    // Only what some of those photos also have.
    expect(tags?.items.map((row) => [row.label, row.count])).toEqual([["bar", 1]]);
    expect(groupIds({ base, changed: true, query: "ba" })[0]).toBe("tags");
  });

  it("offers no row for the search that is on the page already", () => {
    const base: SearchQuery = { ...EMPTY_QUERY, tags: ["evening"] };
    expect(labels("photos", { base })).toEqual([]);
  });

  it("names rows with counts in words", () => {
    const tag = buildPalette(input()).find((g) => g.id === "tags")?.items[0];
    expect(tag && rowName(tag)).toBe("evening, 2 photos");
  });
});

describe("chips", () => {
  const query: SearchQuery = {
    ...EMPTY_QUERY,
    text: " bar ",
    tags: ["evening"],
    year: 2026,
    month: 9,
    camera: "ILCE-7CM2",
  };

  it("lists a chip per parameter", () => {
    expect(queryChips(query).map((chip) => chip.label)).toEqual([
      "“bar”",
      "September 2026",
      "Tag: evening",
      "Camera: ILCE-7CM2",
    ]);
    expect(queryChips({ ...EMPTY_QUERY, year: 2026 })[0]?.label).toBe("2026");
  });

  it("removes one parameter at a time", () => {
    expect(removeChip(query, "text").text).toBe("");
    expect(removeChip(query, "date")).toMatchObject({ year: null, month: null });
    expect(removeChip(query, "tag:evening").tags).toEqual([]);
    expect(removeChip(query, "camera").camera).toBe("");
    expect(removeChip(query, "unknown")).toEqual(query);
  });

  it("describes a choice for the recents list", () => {
    expect(describeQuery({ city: "Berlin" })).toBe("City: Berlin");
    expect(describeQuery({ text: "bar" })).toBe("“bar”");
  });
});

describe("collections file", () => {
  it("drops malformed entries", () => {
    expect(
      decodeCollections({
        albums: [["a", "Album", 3], ["b"], [1, "x", 1], ["c", "C", -1]],
        stories: [],
      }),
    ).toEqual({ albums: [{ id: "a", title: "Album", count: 3 }], stories: [] });
  });

  it("treats a file that is not the expected shape, or decodes to nothing, as an error", () => {
    expect(() => decodeCollections(null)).toThrow();
    expect(() => decodeCollections({ albums: [], stories: "nope" })).toThrow();
    expect(() => decodeCollections({ albums: [["b"]], stories: [] })).toThrow();
  });
});

describe("recents", () => {
  const recent = (n: number) => ({ label: `Tag: ${n}`, href: `/search/?tags=${n}` });

  it("puts the newest first without duplicates and caps the list", () => {
    let list = [recent(1), recent(2)];
    list = addRecent(list, recent(1));
    expect(list.map((entry) => entry.label)).toEqual(["Tag: 1", "Tag: 2"]);
    for (let n = 3; n < 10; n++) list = addRecent(list, recent(n));
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0]).toEqual(recent(9));
  });

  it("parses defensively", () => {
    expect(parseRecents(null)).toEqual([]);
    expect(parseRecents("{")).toEqual([]);
    expect(parseRecents('{"a":1}')).toEqual([]);
    expect(
      parseRecents(
        JSON.stringify([
          recent(1),
          { label: "x", href: "https://evil.test" },
          "no",
          recent(1),
        ]),
      ),
    ).toEqual([recent(1)]);
  });

  it("round-trips through storage and survives a blocked one", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    saveRecents(storage, [recent(1)]);
    expect(loadRecents(storage)).toEqual([recent(1)]);
    saveRecents(storage, []);
    expect(data.has(RECENTS_KEY)).toBe(false);
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadRecents(blocked)).toEqual([]);
    expect(() => saveRecents(blocked, [recent(1)])).not.toThrow();
    expect(loadRecents(undefined)).toEqual([]);
  });
});
