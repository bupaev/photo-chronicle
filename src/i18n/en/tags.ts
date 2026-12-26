export const tags = {
  title: "Tags",
  description: "The tags of the photo chronicle.",
  empty: "There are no tags yet.",
  /** `{title}` is the tag. */
  pageTitle: "{title} — Photo Chronicle",
  pageDescription: "{count} photos tagged “{title}”",
  pageDescriptionOne: "1 photo tagged “{title}”",
  photos: "Photos",
  backLabel: "Back to tags",
  /** Before the tags that some of the photos on the page also have. */
  combine: "Combine with",
  /** `{label}` is a tag, `{count}` the number of photos with it and everything chosen so far. */
  combineOne: "{label}, 1 photo",
  combineMany: "{label}, {count} photos",
} as const;
