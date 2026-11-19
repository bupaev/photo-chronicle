/** The owner's name as published in the site description (an owner's decision, docs/access-control.md). */
const siteAuthor = "Paul Buramensky";

export const en = {
  lang: "en",
  locale: "en_US",
  siteName: "Photo Chronicle",
  /** The bar shown on every page of the local preview that includes private photos. */
  privatePreview: "PRIVATE PREVIEW: this shows private photos, visitors do not see it",
  siteDescription: `A personal photo chronicle by ${siteAuthor}.`,
  nav: {
    skipToContent: "Skip to content",
    rail: "Main",
    bottomBar: "Main",
    railSearch: "Search",
    railTools: "Settings and help",
    collapseRail: "Collapse sidebar",
    expandRail: "Expand sidebar",
    timeline: "Timeline",
    albums: "Albums",
    stories: "Stories",
    map: "Map",
    search: "Search",
    settings: "Settings",
    /** Name of the rail's light/dark switch (it is on when the look is dark). */
    darkTheme: "Dark theme",
  },
  controls: {
    scaleSmall: "Small",
    scaleMedium: "Medium",
    scaleLarge: "Large",
    /** `{value}` is the gap in pixels. */
    spacingValue: "{value} px",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
  },
  settings: {
    title: "Settings",
    description: "Choose how the photos are shown.",
    close: "Close",
    groups: {
      appearance: "Appearance",
      grid: "Grid",
      navigation: "Navigation",
      video: "Video",
      account: "Account",
    },
    rows: {
      theme: "Theme",
      gridScale: "Grid size",
      spacing: "Spacing",
      dateGrouping: "Group by month",
      dateGroupingNote: "Applies to the timeline.",
      videoAutoplay: "Play videos automatically",
      videoAutoplayNote: "Starts muted when a video's page opens. Never in grids.",
      sidebar: "Sidebar",
      sidebarFull: "Full",
      sidebarCompact: "Compact",
      shortcuts: "Keyboard shortcuts",
      signIn: "Sign in",
      signedIn: "Signed in",
      signOut: "Sign out",
    },
  },
  share: {
    /** A quiet line on the page of a shared album, story or photo; `{date}` is the day the link stops working. */
    until: "Shared with you until {date}",
  },
  login: {
    title: "Sign in",
    description: "Sign in to see all photos.",
    loginLabel: "Login",
    passwordLabel: "Password",
    submit: "Sign in",
    /** Shown after a failed attempt; it does not say which of the two was wrong. */
    error: "Wrong login or password.",
  },
  /** Video items in grids, the filmstrip, the palette and stories. */
  video: {
    /** The accessible name of a video's link: `{name}` is the alt text or title, `{duration}` is 0:42. */
    name: "{name}, video, {duration}",
  },
  timeline: {
    title: "Timeline",
    /** `{date}` is replaced with the formatted date. */
    altFallback: "Photo taken on {date}",
    /** Shown at the end of the list when the next part of the timeline could not be loaded. */
    loadFailed: "Could not load more photos.",
    retry: "Retry",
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
    /** The accessible name of the link above the heading that leads back to the list. */
    backLabel: "Back to albums",
  },
  stories: {
    title: "Stories",
    description: "Stories told in photographs.",
    empty: "There are no stories yet.",
    pageTitle: "{title} — Photo Chronicle",
    descriptionFallback: "A photo story from {date}",
    /** The accessible name of the link above the heading that leads back to the list. */
    backLabel: "Back to stories",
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
    /** Button under the popup's thumbnails; `{count}` is how many more it adds. */
    popupMore: "Show {count} more",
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
      current: "Current",
      open: "Settings",
      openKeywords: "preferences options panel",
      /** Extra words the filter matches. */
      themeKeywords: "theme appearance mode night day",
      /**
       * A palette row for each preference listed here (the names of `preferenceDefinitions`; one
       * with more than two values gets a row per value, `label` with `{value}`, the current one
       * marked; one with two gets a single row that switches to the other, named by `values`).
       */
      preferences: {
        gridScale: {
          label: "Grid scale: {value}",
          values: { small: "Small", medium: "Medium", large: "Large" },
          keywords: "grid size scale thumbnails",
        },
        dateGrouping: {
          values: { on: "Turn date grouping on", off: "Turn date grouping off" },
          keywords: "group month headings",
        },
        rail: {
          values: { compact: "Compact sidebar", full: "Full sidebar" },
          keywords: "navigation rail menu collapse expand icons narrow",
        },
      },
      shortcuts: "Keyboard shortcuts",
      shortcutsKeywords: "keys help hotkeys keybindings",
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
  shortcuts: {
    title: "Keyboard shortcuts",
    close: "Close",
    /** Separates alternative keys, e.g. "+ or =". */
    or: "or",
    groups: {
      global: "Global",
      grids: "Timeline and grids",
      collection: "Album and story",
      photo: "Photo",
      zoom: "Zoom",
      palette: "Search palette",
      map: "Map",
    },
    /** What each shortcut does; the keys are in `lib/shortcuts/registry.ts`. */
    actions: {
      openSearch: "Open search",
      showShortcuts: "Show keyboard shortcuts",
      showSettings: "Open or close the settings",
      toggleRail: "Collapse or expand the sidebar",
      closeDialog: "Close the open dialog",
      gridSmall: "Small grid",
      gridMedium: "Medium grid",
      gridLarge: "Large grid",
      gridStep: "Change the grid size",
      backToList: "Back to the list of albums or stories",
      previousPhoto: "Previous photo",
      nextPhoto: "Next photo",
      toggleInfo: "Show or hide the photo info",
      playPause: "Play or pause the video",
      dimLights: "Dim the interface around the photo",
      leavePhoto: "Leave the zoom or the dim mode, then go back",
      zoomToggle: "Zoom to 100% or back to fit",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      zoomFit: "Fit the photo to the screen",
      zoomWheel: "Zoom around the pointer",
      zoomPan: "Pan the zoomed photo",
      paletteMove: "Move between results",
      paletteEnds: "Jump to the first or last result",
      paletteChoose: "Choose the highlighted result",
      paletteNewTab: "Open a link result in a new tab",
      paletteClear: "Clear the text, then close",
      mapPan: "Pan the map",
      mapZoom: "Zoom the map",
      mapMarker: "Open the focused marker",
    },
    /** Key caps; `modApple` and `modOther` are the Cmd / Ctrl modifier by platform. */
    keys: {
      modApple: "⌘",
      modOther: "Ctrl",
      esc: "Esc",
      enter: "Enter",
      space: "Space",
      left: "←",
      right: "→",
      up: "↑",
      down: "↓",
      updown: "↑ ↓",
      arrows: "← ↑ ↓ →",
      home: "Home",
      end: "End",
      scroll: "Scroll",
    },
    /** Spoken names for key caps that are symbols or not a single character. */
    keyNames: {
      modApple: "Command",
      modOther: "Control",
      left: "Left arrow",
      right: "Right arrow",
      up: "Up arrow",
      down: "Down arrow",
      updown: "Up and down arrows",
      arrows: "Arrow keys",
      scroll: "Mouse wheel",
    },
  },
  story: {
    /** Caption links above a block's text; `{time}` is 16:22. */
    showInTimeline: "Show in timeline: {time}",
    /** `{coordinates}` is 52.5208° N, 13.4094° E. */
    showOnMap: "Show on map: {coordinates}",
  },
  /** The copy-link button of the photo, album and story pages. */
  copy: {
    link: "Copy link",
    copied: "Link copied",
    failed: "Could not copy",
  },
  download: {
    /** The photo page's button; `{size}` is the file size, `1.3 MB`. */
    photo: "Download JPEG, {size}",
    video: "Download video, {size}",
    all: "Download all",
    /** The tooltip of "Download all": `{count}` files, `{size}` in all. */
    allDetail: "{count} files, {size}",
    /** The button while it works: `{done}` of `{total}` files are in the archive, `{size}` written so far. */
    progress: "Downloading {done} of {total} · {size}",
    /** Fetching the list of files, before the first byte. */
    preparing: "Preparing…",
    /** Asked before a big download starts. */
    confirm: "{count} files, {size}. Download?",
    start: "Download",
    cancel: "Cancel",
    cancelled: "Download cancelled",
    /** The message once the archive is complete. */
    done: "Done · {count} files, {size}",
    /** The list of files could not be fetched. */
    listFailed: "Could not get the list of files",
    /** A file could not be fetched; `{name}` is its name in the archive. */
    fileFailed: "Could not download {name}",
    saveFailed: "Could not save the archive",
    /** The file picker's description of the archive. */
    zipDescription: "ZIP archive",
    units: { byte: "B", kilobyte: "KB", megabyte: "MB", gigabyte: "GB" },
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
    info: "Photo info",
    infoHide: "Hide photo info",
    zoomExit: "Leave the zoom",
    zoom: "Zoom",
    /** `{key}` is the shortcut, from the registry. */
    shortcuts: "Keyboard shortcuts ({key})",
    settings: "Settings ({key})",
    previous: "Previous photo",
    next: "Next photo",
    /** The link at the first photo leads to the last, and the other way round. */
    previousWrap: "Previous photo — go to the last",
    nextWrap: "Next photo — back to the first",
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
  },
} as const;

export type Dictionary = typeof en;

/**
 * The ONLY strings in which a person's name may appear on the public site without being a leak:
 * the author attribution of the meta tags. `pnpm check:leaks` exempts exactly these strings; the same
 * name anywhere else (alt text, titles, JSON, tags) is still reported.
 */
export const publicAuthorAttributions: readonly string[] = [en.siteDescription];
