/** Back, previous and next on the photo page: they follow the list the photo was opened from. */
export const photoContext = {
  backLabel: "Back to the timeline",
  /** `{title}` is the album or story title, or the tag. */
  backToAlbum: "Back to album {title}",
  backToStory: "Back to story {title}",
  backToTag: "Back to tag {title}",
  backToSearch: "Back to search results",
  /** Shown next to Back: `{title}` is the album, story, tag or "Search results", then the place in it. */
  position: "{title} · {position} / {total}",
  searchTitle: "Search results",
  previous: "Previous photo",
  next: "Next photo",
  /** The link at the first photo leads to the last, and the other way round. */
  previousWrap: "Previous photo — go to the last",
  nextWrap: "Next photo — back to the first",
} as const;
