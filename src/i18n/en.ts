export const en = {
  lang: "en",
  locale: "en_US",
  siteName: "Photo Chronicle",
  siteDescription: "A personal photo chronicle by Paul Buramensky.",
  nav: {
    skipToContent: "Skip to content",
    rail: "Main",
    bottomBar: "Main",
    railSearch: "Search",
    brand: "Photo Chronicle",
    timeline: "Timeline",
    albums: "Albums",
    stories: "Stories",
    map: "Map",
    search: "Search",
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
  albums: {
    title: "Albums",
    description: "Albums of events and places from the photo chronicle.",
    empty: "There are no albums yet.",
    /** `{title}` is the album title. */
    pageTitle: "{title} — Photo Chronicle",
    /** `{count}` photos taken on `{date}`; used when an album has no subtitle or text. */
    descriptionFallback: "{count} photos from {date}",
    photos: "Photos",
  },
  stories: {
    title: "Stories",
    description: "Stories told in photographs.",
    empty: "There are no stories yet.",
    pageTitle: "{title} — Photo Chronicle",
    descriptionFallback: "A photo story from {date}",
  },
  map: {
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
  },
  search: {
    title: "Search",
    description: "Find photos by words and tags.",
    inputLabel: "Search photos",
    inputPlaceholder: "Title, place, album, file name",
    tags: "Tags",
    /** `{tag}` is the tag, `{count}` the number of photos that have it. */
    tagLabel: "{tag}, {count} photos",
    loading: "Loading photos",
    failed: "Could not load the photos. Reload the page to try again.",
    noScript: "Search needs JavaScript. Browse the timeline instead.",
    empty: "No photos match. Try fewer words or tags.",
    /** `{count}` is the number of matching photos. */
    resultsOne: "1 photo found",
    resultsMany: "{count} photos found",
    /** `{shown}` photos displayed of `{count}` found. */
    resultsPartial: "{count} photos found, showing {shown}",
    showMore: "Show more",
    results: "Results",
  },
  photo: {
    /** `{title}` is the photo title or its formatted date. */
    pageTitle: "{title} — Photo Chronicle",
    /** `{date}` is the formatted date, `{place}` the location line. */
    descriptionFallback: "Photo taken on {date}",
    descriptionFallbackWithPlace: "Photo taken on {date} in {place}",
    back: "Back",
    backLabel: "Back to the timeline",
    copyLink: "Copy link",
    linkCopied: "Link copied",
    copyFailed: "Could not copy",
    info: "Photo info",
    previous: "Previous photo",
    next: "Next photo",
    nearby: "Nearby photos",
    details: "Photo details",
    currentPhoto: "Current photo",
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
    },
    openInMap: "Open in OpenStreetMap",
    showOnMap: "Show on map",
    opensInNewTab: "(opens in a new tab)",
  },
} as const;

export type Dictionary = typeof en;
