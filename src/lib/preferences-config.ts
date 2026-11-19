/**
 * Single source of truth for the view preferences stored on `<html>`. The inline boot script in
 * the layout is generated from this, and `src/scripts/preferences/` uses it at runtime. A new
 * preference is one entry here (plus a dictionary label and a control in the settings markup).
 */
type PreferenceDefinition = {
  /** Attribute on `<html>`. */
  attribute: string;
  /** `localStorage` key. */
  storageKey: string;
  values: readonly string[];
  fallback: string;
  /** For two-state preferences: the value that means "on" (a pressed toggle, a checked switch). */
  on?: string;
};

export const preferenceDefinitions = {
  gridScale: {
    attribute: "data-grid-scale",
    storageKey: "pc:grid-scale",
    values: ["small", "medium", "large"],
    fallback: "medium",
  },
  /** Position of the spacing slider (0-4), see `lib/grid/gap.ts`. */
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
    on: "on",
  },
  infoPanel: {
    attribute: "data-info-panel",
    storageKey: "pc:info-panel",
    values: ["open", "closed"],
    fallback: "closed",
    on: "open",
  },
  /**
   * Dim mode on the photo page (`L` toggles): the page darkens around the photo and the interface
   * fades. Other pages ignore it. A stored `off` from an earlier version is not a value any more,
   * so it falls back to `normal` like any unknown text.
   */
  lights: {
    attribute: "data-lights",
    storageKey: "pc:lights",
    values: ["normal", "dim"],
    fallback: "normal",
  },
  /**
   * "Play videos automatically" (off by default): a video's photo page starts it muted, inline.
   * Never used in grids; the grid's scrubbing does not read it.
   */
  videoAutoplay: {
    attribute: "data-video-autoplay",
    storageKey: "pc:video-autoplay",
    values: ["on", "off"],
    fallback: "off",
    on: "on",
  },
  /** Navigation rail from 769 px: `full` (labels) or `compact` (icons only, 56 px). */
  rail: {
    attribute: "data-rail",
    storageKey: "pc:rail",
    values: ["full", "compact"],
    fallback: "full",
  },
} as const satisfies Record<string, PreferenceDefinition>;

export type PreferenceName = keyof typeof preferenceDefinitions;

/** The values a preference can have, derived from its definition. */
export type PreferenceValue<N extends PreferenceName> =
  (typeof preferenceDefinitions)[N]["values"][number];

export type GridScale = PreferenceValue<"gridScale">;

export const THEME_COOKIE = "color-scheme";
export const THEME_ATTRIBUTE = "data-color-scheme";
/** The chosen setting (`system`, `light` or `dark`); `THEME_ATTRIBUTE` holds the resulting look. */
export const THEME_SETTING_ATTRIBUTE = "data-theme-setting";
/** Same lifetime as on paulbu.com. */
export const THEME_COOKIE_MAX_AGE = 21600;
/** The cookie is shared with the main site on this domain; on other hosts it stays host-only. */
export const THEME_COOKIE_DOMAIN = ".paulbu.com";

export function isPreferenceName(value: unknown): value is PreferenceName {
  return typeof value === "string" && value in preferenceDefinitions;
}

/** Every preference, in definition order. */
export const PREFERENCE_NAMES: readonly PreferenceName[] = Object.keys(
  preferenceDefinitions,
).filter(isPreferenceName);
