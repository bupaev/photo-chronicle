export const map = {
  title: "Map",
  description: "Photos on the map, placed by their coordinates.",
  mapLabel: "Map of photos",
  empty: "No photo has coordinates yet.",
  noScript: "The map needs JavaScript. Browse the timeline instead.",
  failed: "Could not load the photos for the map. Reload the page to try again.",
  /** `{alt}` is the photo description. */
  markerPhoto: "Open photo: {alt}",
  /** `{count}` photos, `{alt}` is the description of the newest one. */
  markerCluster: "{count} photos, newest: {alt}",
  /** Popup heading for photos that zooming cannot separate. */
  popupTitle: "{count} photos here",
  /** Button under the popup's thumbnails; `{count}` is how many more it adds. */
  popupMore: "Show {count} more",
} as const;
