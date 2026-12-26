export const search = {
  title: "Search",
  description: "Find photos by words, tags, places, dates and cameras.",
  loading: "Loading photos",
  failed: "Could not load the photos. Reload the page to try again.",
  noScript:
    "The search needs JavaScript. Browse the timeline instead, or open a tag from a photo's info panel.",
  empty: "No photos match. Try fewer words or tags.",
  /** `{count}` is the number of matching photos. */
  resultsOne: "1 photo found",
  resultsMany: "{count} photos found",
  /** `{shown}` photos displayed of `{count}` found. */
  resultsPartial: "{count} photos found, showing {shown}",
  showMore: "Show more",
  results: "Results",
  /** Fixed bar on the results page. */
  barLabel: "Current search",
  refine: "Refine",
  clearAll: "Clear all",
  /** `{label}` is the chip text, e.g. "Tag: evening". */
  removeChip: "Remove filter: {label}",
  /** `{shortcut}` is the key combination, e.g. "Ctrl K". */
  prompt: "Press {shortcut} to search by words, tags, places, dates and cameras.",
  promptTouch: "Tap Search to look up words, tags, places, dates and cameras.",
  chips: {
    /** `{text}` is the typed text. */
    text: "“{text}”",
    tag: "Tag: {value}",
    country: "Country: {value}",
    city: "City: {value}",
    camera: "Camera: {value}",
    lens: "Lens: {value}",
    /** `{year}` only, or `{month}` (a month name) with `{year}`. */
    year: "{year}",
    month: "{month} {year}",
  },
} as const;
