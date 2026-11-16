export const en = {
  lang: "en",
  locale: "en_US",
  siteName: "Photo Chronicle",
  siteDescription: "A personal photo chronicle by Paul Buramensky.",
  home: {
    intro:
      "A personal chronicle of photographs, ordered by the day they were taken. The gallery is being built.",
    linkLabel: "paulbu.com",
  },
} as const;

export type Dictionary = typeof en;
