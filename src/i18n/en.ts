export const en = {
  lang: "en",
  locale: "en_US",
  siteName: "Photo Chronicle",
  siteDescription: "A personal photo chronicle by Paul Buramensky.",
  nav: {
    skipToContent: "Skip to content",
    rail: "Main",
    bottomBar: "Main",
    brand: "Photo Chronicle",
    timeline: "Timeline",
    settings: "Settings",
  },
  controls: {
    group: "View options",
    gridScale: "Grid scale",
    scaleSmall: "Small",
    scaleMedium: "Medium",
    scaleLarge: "Large",
    dateGrouping: "Group by month",
    dateGroupingShort: "By month",
    themeIsLight: "Light theme. Switch to dark",
    themeIsDark: "Dark theme. Switch to light",
    themeLight: "Light",
    themeDark: "Dark",
  },
  settings: {
    title: "Settings",
    description: "Choose how the photos are shown.",
    close: "Close",
  },
  timeline: {
    title: "Timeline",
    /** `{date}` is replaced with the formatted date. */
    altFallback: "Photo taken on {date}",
  },
} as const;

export type Dictionary = typeof en;
