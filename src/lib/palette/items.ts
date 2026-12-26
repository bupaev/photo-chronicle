import type { IconName } from "@/lib/icons";
import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { NAV_ITEMS, SEARCH_ITEM } from "@/lib/nav";
import { contextQuery, searchContext } from "@/lib/photo/context";
import { preferenceDefinitions, PREFERENCE_NAMES, type PreferenceName } from "@/lib/preferences-config";
import type { ThemeSetting } from "@/lib/theme";
import { describeQuery } from "@/lib/search/chips";
import { filterEntries } from "@/lib/search/match";
import { normalizeText, queryWords } from "@/lib/search/normalize";
import { isEmptyQuery, searchHref, type FacetKey, type SearchQuery } from "@/lib/search/query";
import type { SearchEntry } from "@/lib/search/records";
import { formatDate, formatMonth } from "@/lib/dates";
import type { GridItem } from "@/lib/grid/item";
import type { PaletteCollection, PaletteCollections } from "./collections";
import { facetsFor, type FacetCount } from "./facets";
import { rankItems, wordScore } from "./rank";
import type { Recent } from "./recents";
import { shortcutKey } from "@/lib/shortcuts/registry";
import { photoHref } from "@/lib/photo/href";
import { collectionHref } from "@/lib/collection/href";
import { videoName } from "@/lib/grid/video";

/** Rows a group shows before "Show all"; photos have their own limit. */
export const GROUP_LIMIT = 6;
const PHOTO_LIMIT = 8;

export type PaletteGroupId =
  | "photos"
  | "pages"
  | "recents"
  | "dates"
  | "albums"
  | "stories"
  | "places"
  | "tags"
  | "cameras"
  | "lenses"
  | "settings";

/** What choosing a row that does not navigate does. */
export type PaletteCommand =
  | { type: "expand"; group: PaletteGroupId }
  | { type: "clear-recents" }
  /** Adds a tag to the search and keeps the palette open, so that several can be chosen. */
  | { type: "add-tag"; tag: string }
  | { type: "theme"; theme: ThemeSetting }
  | { type: "preference"; name: PreferenceName; value: string }
  | { type: "overlay"; id: "settings" | "shortcuts" };

export type PaletteItem = {
  /** Unique within the palette; the value of the command row. */
  id: string;
  label: string;
  icon: IconName | null;
  /** Photo count shown as "× 12"; null for rows without one. */
  count: number | null;
  /** Muted text after the label (a date). */
  detail: string;
  /** Photo rows: the item whose thumbnail is shown. */
  thumb: GridItem | null;
  /** Link rows. */
  href: string | null;
  command: PaletteCommand | null;
  /** Saved to the recents list when a link row is chosen. */
  recent: Recent | null;
  /** The setting row that reflects the current state. */
  current: boolean;
  /** The key that does the same, shown at the right as a key cap. */
  hint: string;
};

export type PaletteGroup = {
  id: PaletteGroupId;
  label: string;
  icon: IconName;
  items: PaletteItem[];
};

export type PaletteSettings = {
  theme: ThemeSetting;
  /** The current value of every preference, by name (a missing one counts as its default). */
  preferences: Readonly<Record<string, string>>;
};

export type PaletteInput = {
  entries: readonly SearchEntry[];
  collections: PaletteCollections;
  /** What the visitor typed. */
  query: string;
  /** The search so far, which the palette refines: the results page's, and the tags chosen here. */
  base: SearchQuery;
  /** `base` was changed in the palette, so its photos are not on the page yet. */
  changed: boolean;
  recents: readonly Recent[];
  settings: PaletteSettings;
  /** Groups whose "Show all" was chosen. */
  expanded: ReadonlySet<PaletteGroupId>;
};

type Row = { item: PaletteItem; keywords?: string };

function item(
  partial: Partial<PaletteItem> & Pick<PaletteItem, "id" | "label">,
): PaletteItem {
  return {
    icon: null,
    count: null,
    detail: "",
    thumb: null,
    href: null,
    command: null,
    recent: null,
    current: false,
    hint: "",
    ...partial,
  };
}

/** What a row is matched against: label, extra words and detail. */
function searchable(row: Row): string {
  return `${row.item.label} ${row.keywords ?? ""} ${row.item.detail}`;
}

/** Keeps matching rows in rank order and caps the group with a "Show all" row. */
function finish(
  group: Omit<PaletteGroup, "items">,
  rows: Row[],
  words: readonly string[],
  expanded: ReadonlySet<PaletteGroupId>,
): PaletteGroup | null {
  const ranked = rankItems(rows, words, searchable).map((row) => row.item);
  if (ranked.length === 0) return null;
  if (ranked.length <= GROUP_LIMIT || expanded.has(group.id)) {
    return { ...group, items: ranked };
  }
  return {
    ...group,
    items: [
      ...ranked.slice(0, GROUP_LIMIT),
      item({
        id: `expand:${group.id}`,
        label: fill(en.palette.showAll, {
          count: String(ranked.length),
          group: group.label.toLowerCase(),
        }),
        icon: "chevronDown",
        command: { type: "expand", group: group.id },
      }),
    ],
  };
}

/** A link row that refines the results page; choosing it is remembered by its own chip text. */
function filterRow(
  id: string,
  label: string,
  count: number,
  icon: IconName,
  base: SearchQuery,
  patch: Partial<SearchQuery>,
): Row {
  const href = searchHref({ ...base, ...patch });
  return {
    item: item({
      id,
      label,
      count,
      icon,
      href,
      recent: { label: describeQuery({ ...base, ...patch }), href },
    }),
  };
}

function facetRows(
  kind: FacetKey,
  values: readonly FacetCount[],
  icon: IconName,
  base: SearchQuery,
): Row[] {
  const current = normalizeText(base[kind]);
  return values
    .filter(({ value }) => normalizeText(value) !== current)
    .map(({ value, count }) =>
      filterRow(`${kind}:${normalizeText(value)}`, value, count, icon, base, {
        [kind]: value,
      }),
    );
}

/** The lowest `wordScore` for a match at the start of a word. */
const WORD_START = 3;

function pageRows(): Row[] {
  return [...NAV_ITEMS, SEARCH_ITEM].map(({ id, href, icon }) => ({
    item: item({ id: `page:${href}`, label: en.palette.pages[id], icon, href }),
    keywords: en.palette.pageKeywords[id],
  }));
}

type PreferenceLabels = {
  label?: string;
  values: Readonly<Record<string, string>>;
  keywords?: string;
};

/** Icons per value for the preferences that have a meaningful one; the rest get the settings icon. */
const PREFERENCE_ICONS: Partial<Record<PreferenceName, Readonly<Record<string, IconName>>>> = {
  gridScale: { small: "scaleSmall", medium: "scaleMedium", large: "scaleLarge" },
  dateGrouping: { on: "calendar", off: "calendar" },
  rail: { compact: "chevronLeft", full: "chevronRight" },
};

/** The key that does the same as the row, for the preferences that have one. */
const PREFERENCE_HINTS: Partial<Record<PreferenceName, Parameters<typeof shortcutKey>[0]>> = {
  rail: "rail",
};

/**
 * Rows for the preferences that have labels in the dictionary (`palette.settings.preferences`),
 * built from `preferenceDefinitions`: a preference with two values is one row that switches to the
 * other (named by it), one with more has a row per value, the current one marked.
 */
function preferenceRows(settings: PaletteSettings): Row[] {
  const labelled: Readonly<Record<string, PreferenceLabels | undefined>> =
    en.palette.settings.preferences;
  return PREFERENCE_NAMES.flatMap((name) => {
    const labels = labelled[name];
    if (!labels) return [];
    const { values, fallback } = preferenceDefinitions[name];
    const current = settings.preferences[name] ?? fallback;
    const make = (value: string, id: string, label: string, isCurrent: boolean): Row => {
      const hint = PREFERENCE_HINTS[name];
      return {
        item: item({
          id,
          label,
          icon: PREFERENCE_ICONS[name]?.[value] ?? "settings",
          detail: isCurrent ? en.palette.settings.current : "",
          current: isCurrent,
          hint: hint ? shortcutKey(hint) : "",
          command: { type: "preference", name, value },
        }),
        keywords: labels.keywords ?? "",
      };
    };
    if (values.length === 2) {
      const target = values.find((value) => value !== current) ?? current;
      return [make(target, `setting:${name}`, labels.values[target] ?? target, false)];
    }
    return values.map((value) =>
      make(
        value,
        `setting:${name}:${value}`,
        fill(labels.label ?? "{value}", { value: labels.values[value] ?? value }),
        value === current,
      ),
    );
  });
}

function settingRows(settings: PaletteSettings): Row[] {
  const themes: { theme: ThemeSetting; name: string; icon: IconName }[] = [
    { theme: "system", name: en.controls.themeSystem, icon: "monitor" },
    { theme: "light", name: en.controls.themeLight, icon: "sun" },
    { theme: "dark", name: en.controls.themeDark, icon: "moon" },
  ];
  return [
    {
      item: item({
        id: "setting:open",
        label: en.palette.settings.open,
        icon: "settings",
        hint: shortcutKey("settings"),
        command: { type: "overlay", id: "settings" },
      }),
      keywords: en.palette.settings.openKeywords,
    },
    ...themes.map(({ theme, name, icon }) => ({
      item: item({
        id: `setting:theme:${theme}`,
        label: fill(en.palette.settings.theme, { name }),
        icon,
        detail: theme === settings.theme ? en.palette.settings.current : "",
        current: theme === settings.theme,
        command: { type: "theme" as const, theme },
      }),
      keywords: en.palette.settings.themeKeywords,
    })),
    ...preferenceRows(settings),
    {
      item: item({
        id: "setting:shortcuts",
        label: en.palette.settings.shortcuts,
        icon: "keyboard",
        hint: shortcutKey("help"),
        command: { type: "overlay", id: "shortcuts" },
      }),
      keywords: en.palette.settings.shortcutsKeywords,
    },
  ];
}

function collectionRows(
  kind: "album" | "story",
  entries: readonly PaletteCollection[],
  icon: IconName,
): Row[] {
  return entries.map((entry) => ({
    item: item({
      id: `${kind}:${entry.id}`,
      label: entry.title,
      count: entry.count,
      icon,
      href: collectionHref(kind, entry.id),
    }),
  }));
}

const MONTH_NAMES = Array.from({ length: 12 }, (_, index) =>
  normalizeText(
    formatMonth(`2000-${String(index + 1).padStart(2, "0")}`).split(" ")[0] ?? "",
  ),
);

/** Month rows are offered only when a word starts a month name ("sep", "septem"). */
function mentionsMonth(words: readonly string[]): boolean {
  return words.some(
    (word) =>
      word.length >= 3 &&
      !/\d/.test(word) &&
      MONTH_NAMES.some((name) => name.startsWith(word)),
  );
}

function photoLabel(entry: SearchEntry): { label: string; detail: string } {
  const date = formatDate(entry.item.takenAt);
  return entry.title === ""
    ? { label: date, detail: "" }
    : { label: entry.title, detail: date };
}

/**
 * How well a photo matches: a word at the start of the title (or of a title word) ranks above a
 * word at the start of any other searchable text, which ranks above a plain substring. Uses the
 * same word scale as the other rows (`wordScore`), with the text as the second tier.
 */
function photoScore(entry: SearchEntry, words: readonly string[]): number {
  const title = normalizeText(entry.title);
  let total = 0;
  for (const word of words) {
    const inTitle = wordScore(word, title);
    if (inTitle >= WORD_START) total += inTitle;
    else if (wordScore(word, entry.text) >= WORD_START) total += 2;
    else total += 1;
  }
  return total;
}

function photosGroup(input: PaletteInput, words: readonly string[]): PaletteGroup | null {
  const text = input.query.trim();
  const matched = filterEntries(input.entries, { ...input.base, text });
  if (matched.length === 0) return null;
  const ranked = matched
    .map((entry, index) => ({ entry, index, score: photoScore(entry, words) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ entry }) => entry);
  const href = searchHref({ ...input.base, text });
  // Photos open in the context of what the palette found, so next and previous stay in it.
  const photoContext = contextQuery(searchContext(href.replace(/^\/search\//, "")));
  const rows = ranked.slice(0, PHOTO_LIMIT).map((entry) => {
    const { label, detail } = photoLabel(entry);
    return item({
      id: `photo:${entry.item.id}`,
      label,
      detail,
      thumb: entry.item,
      href: photoHref(entry.item.id, photoContext),
    });
  });
  rows.push(
    item({
      id: "see-all",
      label: fill(matched.length === 1 ? en.palette.seeAllOne : en.palette.seeAll, {
        count: String(matched.length),
        query: text,
      }),
      icon: "search",
      href,
      recent: { label: describeQuery({ ...input.base, text }), href },
    }),
  );
  return { id: "photos", label: en.palette.groups.photos, icon: "timeline", items: rows };
}

/** The row that shows the photos of the search put together in the palette. */
function showGroup(input: PaletteInput): PaletteGroup | null {
  const count = filterEntries(input.entries, input.base).length;
  if (!input.changed || count === 0) return null;
  const href = searchHref(input.base);
  const row = item({
    id: "show",
    label: fill(count === 1 ? en.palette.showPhotosOne : en.palette.showPhotos, { count: String(count) }),
    icon: "search",
    href,
    recent: isEmptyQuery(input.base) ? null : { label: describeQuery(input.base), href },
  });
  return { id: "photos", label: en.palette.groups.photos, icon: "timeline", items: [row] };
}

/**
 * Every group of the palette for the current input, in display order. The empty query lists
 * everything; typing filters each group (AND over words, prefix matches first) and puts matching
 * photos on top. On the results page, `base` narrows the facet counts and is kept by every
 * choice, so the palette refines the current search. A tag is added to it with the palette still
 * open; the tags then come first, only those that some of the photos so far also have.
 */
export function buildPalette(input: PaletteInput): PaletteGroup[] {
  const words = queryWords(input.query);
  const typing = words.length > 0;
  const facets = facetsFor(input.entries, input.base);
  const { expanded, base } = input;
  const names = en.palette.groups;

  // Choices the current search already has would change nothing, so they are not offered.
  const dateRows = [
    ...facets.years
      .filter(({ value }) => !(Number(value) === base.year && base.month === null))
      .map(({ value, count }) =>
        filterRow(`year:${value}`, value, count, "calendar", base, {
          year: Number(value),
          month: null,
        }),
      ),
    ...(typing && mentionsMonth(words)
      ? facets.months
          .filter(({ year, month }) => !(year === base.year && month === base.month))
          .map(({ year, month, count }) =>
            filterRow(
              `month:${year}-${month}`,
              formatMonth(`${year}-${String(month).padStart(2, "0")}`),
              count,
              "calendar",
              base,
              { year, month },
            ),
          )
      : []),
  ];

  const recentRows: Row[] = input.recents.map((recent) => ({
    item: item({
      id: `recent:${recent.href}`,
      label: recent.label,
      icon: "clock",
      href: recent.href,
    }),
  }));

  const tagRows = facets.tags
    .filter(({ value }) => !base.tags.includes(value))
    .map(({ value, count }) => ({
      item: item({
        id: `tag:${value}`,
        label: value,
        count,
        icon: "tag",
        command: { type: "add-tag" as const, tag: value },
      }),
    }));
  const tagsGroup = finish({ id: "tags", label: names.tags, icon: "tag" }, tagRows, words, expanded);
  const tagsFirst = input.changed && base.tags.length > 0;

  const groups: (PaletteGroup | null)[] = [
    typing ? null : showGroup(input),
    tagsFirst ? tagsGroup : null,
    typing ? photosGroup(input, words) : null,
    finish(
      { id: "pages", label: names.pages, icon: "timeline" },
      pageRows(),
      words,
      expanded,
    ),
    finish(
      { id: "recents", label: names.recents, icon: "clock" },
      recentRows,
      words,
      expanded,
    ),
    finish(
      { id: "dates", label: names.dates, icon: "calendar" },
      dateRows,
      words,
      expanded,
    ),
    finish(
      { id: "albums", label: names.albums, icon: "albums" },
      collectionRows("album", input.collections.albums, "albums"),
      words,
      expanded,
    ),
    finish(
      { id: "stories", label: names.stories, icon: "stories" },
      collectionRows("story", input.collections.stories, "stories"),
      words,
      expanded,
    ),
    finish(
      { id: "places", label: names.places, icon: "mapPin" },
      [
        ...facetRows("country", facets.countries, "mapPin", base),
        ...facetRows("city", facets.cities, "mapPin", base),
      ],
      words,
      expanded,
    ),
    tagsFirst ? null : tagsGroup,
    finish(
      { id: "cameras", label: names.cameras, icon: "camera" },
      facetRows("camera", facets.cameras, "camera", base),
      words,
      expanded,
    ),
    finish(
      { id: "lenses", label: names.lenses, icon: "aperture" },
      facetRows("lens", facets.lenses, "aperture", base),
      words,
      expanded,
    ),
    finish(
      { id: "settings", label: names.settings, icon: "settings" },
      settingRows(input.settings),
      words,
      // Eight short rows that belong together: never folded behind "Show all".
      new Set([...expanded, "settings" as const]),
    ),
  ];

  const result = groups.flatMap((group) => (group ? [group] : []));
  const recents = result.find((group) => group.id === "recents");
  if (recents && !typing) {
    recents.items.push(
      item({
        id: "clear-recents",
        label: en.palette.clearRecents,
        icon: "close",
        command: { type: "clear-recents" },
      }),
    );
  }
  return result;
}

/** Rows a visitor can choose: everything except the "Show all" and "Clear" helpers. */
function countResults(groups: readonly PaletteGroup[]): number {
  return groups.reduce(
    (total, group) =>
      total +
      group.items.filter(
        (row) => row.command?.type !== "expand" && row.command?.type !== "clear-recents",
      ).length,
    0,
  );
}

/** The sentence for the live region. */
export function paletteSummary(groups: readonly PaletteGroup[]): string {
  const count = countResults(groups);
  if (count === 0) return en.palette.empty;
  if (count === 1) return en.palette.resultsOne;
  return fill(en.palette.resultsMany, { count: String(count) });
}

/** Accessible name of a row: the visible text with its count in words, not as "×". */
export function rowName(row: PaletteItem): string {
  const text = row.detail === "" ? row.label : `${row.label}, ${row.detail}`;
  const base = row.thumb?.duration === undefined ? text : videoName(text, row.thumb.duration);
  if (row.count === null) return base;
  return fill(row.count === 1 ? en.palette.countPhotosOne : en.palette.countPhotos, {
    label: row.label,
    count: String(row.count),
  });
}
