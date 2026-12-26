export const palette = {
  dialogTitle: "Search",
  inputLabel: "Search photos, places, tags and more",
  placeholder: "Search photos, places, tags …",
  close: "Close search",
  loading: "Loading",
  failed: "Could not load the search data.",
  retry: "Try again",
  empty: "Nothing found",
  /** `{count}` selectable rows for the live region. */
  resultsOne: "1 result",
  resultsMany: "{count} results",
  /** `{count}` photos, announced instead of "×". */
  countPhotos: "{label}, {count} photos",
  countPhotosOne: "{label}, 1 photo",
  /** `{count}` is the number of rows, `{group}` the lower-case group name. */
  showAll: "Show all {count} {group}",
  /** `{count}` photos match `{query}`. */
  seeAll: "See all {count} photos for “{query}”",
  seeAllOne: "See the 1 photo for “{query}”",
  /** The photos of the tags chosen in the palette. */
  showPhotos: "Show {count} photos",
  showPhotosOne: "Show 1 photo",
  /** Name of the row of chosen filters under the text field. */
  chosen: "Current search",
  clearRecents: "Clear",
  groups: {
    photos: "Photos",
    pages: "Pages",
    recents: "Recents",
    dates: "Dates",
    albums: "Albums",
    stories: "Stories",
    places: "Places",
    tags: "Tags",
    cameras: "Cameras",
    lenses: "Lenses",
    settings: "Settings",
  },
  pages: {
    timeline: "Timeline",
    albums: "Albums",
    stories: "Stories",
    tags: "Tags",
    map: "Map",
    search: "All photos",
  },
  settings: {
    /** `{name}` is System, Light or Dark. */
    theme: "Theme: {name}",
    current: "Current",
    open: "Settings",
    openKeywords: "preferences options panel",
    /** Extra words the filter matches. */
    themeKeywords: "theme appearance mode night day",
    /**
     * A palette row for each preference listed here (the names of `preferenceDefinitions`; one
     * with more than two values gets a row per value, `label` with `{value}`, the current one
     * marked; one with two gets a single row that switches to the other, named by `values`).
     */
    preferences: {
      gridScale: {
        label: "Grid scale: {value}",
        values: { small: "Small", medium: "Medium", large: "Large" },
        keywords: "grid size scale thumbnails",
      },
      dateGrouping: {
        values: { on: "Turn date grouping on", off: "Turn date grouping off" },
        keywords: "group month headings",
      },
      rail: {
        values: { compact: "Compact sidebar", full: "Full sidebar" },
        keywords: "navigation rail menu collapse expand icons narrow",
      },
    },
    shortcuts: "Keyboard shortcuts",
    shortcutsKeywords: "keys help hotkeys keybindings",
  },
  /** Words that make a page row match. */
  pageKeywords: {
    timeline: "home photos all",
    albums: "events places",
    stories: "story",
    tags: "keywords topics",
    map: "locations gps",
    search: "find results filter",
  },
} as const;
