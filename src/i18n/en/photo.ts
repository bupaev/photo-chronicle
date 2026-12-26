export const photo = {
  /** `{title}` is the photo title or its formatted date. */
  pageTitle: "{title} — Photo Chronicle",
  /** `{date}` is the formatted date, `{place}` the location line. */
  descriptionFallback: "Photo taken on {date}",
  descriptionFallbackWithPlace: "Photo taken on {date} in {place}",
  back: "Back",
  info: "Photo info",
  infoHide: "Hide photo info",
  zoomExit: "Leave the zoom",
  zoom: "Zoom",
  /** `{key}` is the shortcut, from the registry. */
  shortcuts: "Keyboard shortcuts ({key})",
  settings: "Settings ({key})",
  nearby: "Nearby photos",
  /** The Play button over a video's poster; `{duration}` is 0:42. */
  playVideo: "Play video, {duration}",
  /** The player's accessible name. */
  videoPlayer: "Video player",
  details: "Photo details",
  labels: {
    taken: "Taken",
    file: "File",
    album: "Album",
    story: "Story",
    tags: "Tags",
    location: "Location",
    size: "Size",
    camera: "Camera",
    lens: "Lens",
    exposure: "Exposure",
    duration: "Duration",
    audio: "Audio",
  },
  audioYes: "Yes",
  audioNo: "No sound",
  openInMap: "Open in OpenStreetMap",
  showOnMap: "Show on map",
  opensInNewTab: "(opens in a new tab)",
} as const;
