export const albums = {
  title: "Albums",
  description: "Albums of events and places from the photo chronicle.",
  empty: "There are no albums yet.",
  /** `{title}` is the album title. */
  pageTitle: "{title} — Photo Chronicle",
  /** `{count}` photos taken on `{date}`; used when an album has no subtitle or text. */
  descriptionFallback: "{count} photos from {date}",
  photos: "Photos",
  /** The accessible name of the link above the heading that leads back to the list. */
  backLabel: "Back to albums",
} as const;
