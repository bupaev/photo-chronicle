/**
 * Single source of truth for the view preferences stored on `<html>`. The inline boot script in
 * the layout is generated from this, and `src/scripts/preferences.ts` uses it at runtime.
 */
export type PreferenceName = "gridScale" | "gridGap" | "dateGrouping" | "infoPanel" | "rail";

export type PreferenceDefinition = {
  /** Attribute on `<html>`. */
  attribute: string;
  /** `localStorage` key. */
  storageKey: string;
  values: readonly string[];
  fallback: string;
};

export const preferenceDefinitions = {
  gridScale: {
    attribute: "data-grid-scale",
    storageKey: "pc:grid-scale",
    values: ["small", "medium", "large"],
    fallback: "medium",
  },
  /** Position of the spacing slider (0-4), see `lib/timeline/gap.ts`. */
  gridGap: {
    attribute: "data-grid-gap",
    storageKey: "pc:grid-gap",
    values: ["0", "1", "2", "3", "4"],
    fallback: "3",
  },
  dateGrouping: {
    attribute: "data-date-grouping",
    storageKey: "pc:date-grouping",
    values: ["on", "off"],
    fallback: "on",
  },
  infoPanel: {
    attribute: "data-info-panel",
    storageKey: "pc:info-panel",
    values: ["open", "closed"],
    fallback: "closed",
  },
  /** Navigation rail from 769 px: `full` (labels) or `compact` (icons only, 56 px). */
  rail: {
    attribute: "data-rail",
    storageKey: "pc:rail",
    values: ["full", "compact"],
    fallback: "full",
  },
} as const satisfies Record<PreferenceName, PreferenceDefinition>;

export type GridScale = (typeof preferenceDefinitions.gridScale.values)[number];

export const THEME_COOKIE = "color-scheme";
export const THEME_ATTRIBUTE = "data-color-scheme";
/** The chosen setting (`system`, `light` or `dark`); `THEME_ATTRIBUTE` holds the resulting look. */
export const THEME_SETTING_ATTRIBUTE = "data-theme-setting";
/** Same lifetime as on paulbu.com. */
export const THEME_COOKIE_MAX_AGE = 21600;
/** The cookie is shared with the main site on this domain; on other hosts it stays host-only. */
export const THEME_COOKIE_DOMAIN = ".paulbu.com";

export function isGridScale(value: unknown): value is GridScale {
  return preferenceDefinitions.gridScale.values.some((scale) => scale === value);
}
