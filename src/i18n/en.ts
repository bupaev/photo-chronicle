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
    themeIsSystem: "System theme. Switch to light",
    themeIsLight: "Light theme. Switch to dark",
    themeIsDark: "Dark theme. Switch to system",
    themeSystem: "System",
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
    shortcutApple: "⌘K",
    shortcutOther: "Ctrl K",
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
  },
  palette: {
    dialogTitle: "Search",
    inputLabel: "Search photos, places, tags and more",
    placeholder: "Search photos, places, tags …",
    escape: "ESC",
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
    clearRecents: "Clear",
    clearRecentsLabel: "Clear recent searches",
    hintOpen: "Open",
    hintNewTab: "New tab",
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
      map: "Map",
      search: "All photos",
    },
    settings: {
      /** `{name}` is System, Light or Dark. */
      theme: "Theme: {name}",
      /** `{size}` is Small, Medium or Large. */
      gridScale: "Grid scale: {size}",
      groupingOn: "Turn date grouping on",
      groupingOff: "Turn date grouping off",
      current: "Current",
      /** Extra words the filter matches. */
      themeKeywords: "theme appearance mode night day",
      gridKeywords: "grid size scale thumbnails",
      groupingKeywords: "group month headings",
    },
    /** Words that make a page row match. */
    pageKeywords: {
      timeline: "home photos all",
      albums: "events places",
      stories: "story",
      map: "locations gps",
      search: "find results filter",
    },
  },
  photo: {
    /** `{title}` is the photo title or its formatted date. */
    pageTitle: "{title} — Photo Chronicle",
    /** `{date}` is the formatted date, `{place}` the location line. */
    descriptionFallback: "Photo taken on {date}",
    descriptionFallbackWithPlace: "Photo taken on {date} in {place}",
    back: "Back",
    backLabel: "Back to the timeline",
    /** `{title}` is the album or story title. */
    backToAlbum: "Back to album {title}",
    backToStory: "Back to story {title}",
    backToSearch: "Back to search results",
    /** Shown next to Back: `{title}` is the album, story or "Search results", then the place in it. */
    contextPosition: "{title} · {position} / {total}",
    contextSearch: "Search results",
    copyLink: "Copy link",
    linkCopied: "Link copied",
    copyFailed: "Could not copy",
    info: "Photo info",
    zoom: "Zoom",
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
