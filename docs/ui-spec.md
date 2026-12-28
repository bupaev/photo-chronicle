# UI specification

The UI contract: shell, timeline, photo page, albums, stories, search and map, and the keyboard
shortcuts. How it is built is in [architecture.md](architecture.md). Sources: Figma "Design" page
(visual style), wireframes in [wireframes/](wireframes/) (structure), paulbu.com (brand),
Samsung Gallery and photos.sambecker.com (minimalism). UI language: English; every string the
site writes comes from `src/i18n/en/` (Leaflet's zoom control and attribution are Leaflet's own).

## Principles

- Photos are the interface. No cards, shadows, glass panels or decorative borders around
  content. The brand (gold `--color-accent`, pinstripes, Dosis, skewed parallelogram) lives
  in the navigation only.
- State that changes layout is stored on `<html>` as data attributes and applied by CSS:
  `data-color-scheme`, `data-grid-scale` (`small` | `medium` | `large`),
  `data-grid-gap` (`0`-`4`, see "Grid spacing"), `data-date-grouping` (`on` | `off`),
  `data-info-panel` (`open` | `closed`), `data-rail` (`full` | `compact`), `data-lights` (`normal` | `dim`, the photo page's dim mode, `L`). The page declares its kind
  once (`data-page`: `photo`, `grid`, `map`, `other`) and the open overlay is `data-overlay`.
  An inline head script restores them before first paint (no flash); controls only flip the
  attribute and persist it. Theme has three
  settings (see "Theme" below); `data-color-scheme` holds the resulting look and
  `data-theme-setting` the setting. Light and Dark are persisted in the `color-scheme` cookie
  (shared with paulbu.com), System is the absence of that cookie; the rest is in `localStorage`
  (`pc:grid-scale`, `pc:grid-gap`, `pc:date-grouping`, `pc:info-panel`, `pc:rail`, `pc:lights`, `pc:video-autoplay`). Defaults:
  System theme, `medium`, spacing position 3 (8 px), grouping `on`, info panel `closed`, rail `full`, lights `normal`, video autoplay `off`.
- Reading works without JavaScript as far as static HTML goes: the timeline's newest 60 photos, the
  album and story lists and pages, and photo pages with previous/next links and Back are plain
  links. Search, the map, the rest of the timeline, the palette, settings, shortcuts, context
  navigation, zoom and swipe need JavaScript (search and the map say so on their pages).
- Accessibility: WCAG A at least — landmarks, visible focus (2 px accent outline),
  keyboard access to every control, `alt` on every image, hit targets ≥ 44 px on touch.
- Breakpoints (from `variables.scss`): mobile < 769 px, tablet 769–1215 px, desktop ≥ 1216 px.

## Shell

**Navigation rail** (tablet and desktop) — fixed to the left edge, full height, with no
background or border of its own, as on paulbu.com/cv/: the items read as one group by
position alone.

- Desktop: 168 px wide, icon with the label to its right. Tablet: 80 px wide, label under
  the icon. That is the `full` mode (`data-rail="full"`, the default); see "Compact rail" below.
- Three vertical groups, as in the wireframe: top (reserved for Search), middle (sections),
  bottom (grid size, the light/dark switch, Settings and the collapse chevron). Only destinations that exist are rendered: today the middle group
  is **Timeline**, **Albums**, **Stories**, **Tags** and **Map**, and the top group holds **Search**; the detail pages of a section keep it highlighted.
- The sections are 16 px apart (the other items touch); the rail keeps its `overflow: auto`, so on a
  short window (the 80 px tablet rail at 768 px tall) it scrolls instead of clipping.
- Item: menu illustration (40 px; 36 px in the compact column) + label in Dosis 400, 1.25 rem,
  sentence case. The illustrations (`src/lib/menu-icons.ts`) are hand-drawn line icons in the manner of
  paulbu.com/cv/: a 48 unit grid, one 1.5 unit stroke (about 1.2 px at 40 px), round caps and joins,
  `currentColor` only, a few small details each (sun and peaks, sprocket holes, two roads); every
  element uses that one stroke (no dash patterns: a dotted route read as noise at 30 px).
  Search is a lens over a photo; Timeline a piece of film strip, upright, gently bent, with
  scissor-cut ends, perforations down both edges and two frames, a landscape (peaks) and a portrait; Albums
  an open folder (tab on the back sheet, slanted front flap) with a landscape (2:1) print of peaks and sun,
  tilted, peeking out in front of the tab; Stories a page led by the same two pictures as Timeline, set across it
  from each other, with short lines of text beside each; Tags two tags of the same size, the one behind moved
  aside so that it shows by an even gap; Map a pin
  standing on a map drawn in perspective with a road and its branch. The mobile bar draws the same set
  (and Search, and Settings as the same plain sliders as on the rail) at 30 px. Only the four sections and the mobile bar use these; every other rail
  button (Search, Settings, the collapse chevron, the grid sizes) uses the simple line
  icons of the photo toolbar (`src/lib/icons.ts`) at 80% of the illustrations' size, with their line
  weight, centred in a box of the full size (`--rail-icon`: 40 px, 36 px on the compact rail), so 32 and 29 px. The marks
  (`src/styles/rail-item.scss`, colours in `tokens.scss`): the active item's icon is filled under its lines in
  two tones: solid gold, like the chosen grid size, for its body and for what its pictures show (peaks, sun, person,
  the pin), and a soft one (`--accent-soft`: see-through gold, in the dark theme amber, as gold turns olive on navy)
  for what lies behind (the skies of photos, the second tag, the land); holes stay empty. In the dark theme the
  white lines cast a small dark shadow on the gold. Hover, the active item included, as in the paulbu.com menu: a skewed gold gradient with rounded corners sweeps in behind the label in 250 ms and
  the icon grows by 5%; a press enlarges the highlight by 10%. The mobile bottom bar fills
  the active icon the same way.

**Quick controls** (desktop rail only, JavaScript only). *Grid size* (only where a photo grid is on screen: the
timeline, an album, a tag and results that are not empty): the three scale icons as plain
buttons (`aria-pressed`, tooltips always on), a row of three on the wide rail and a column on the narrow
and compact ones, over the same `gridScale` preference as everything else (keys 1 to 3 keep working and the
buttons follow). The selected size has a solid gold fill (the accent) and keeps the text colour
for its lines; in the dark theme a small dark shadow parts the white lines from the gold. *Light/dark switch*: a rail
item like Settings (same row, icon box, Dosis label, hover sweep and tooltip on the compact rail) whose icon is
the animated sun and moon of paulbu.com (`rail-theme-icon.astro`): both on a track that slides, the
two names cross-fading; the sun is a gold outline, thicker than the other icons as gold is faint on white, the moon light blue (the hue of the dark page) with paler stars;
the sun spins and the moon pulses and twinkles on hover. It is a `role="switch"` ("Dark theme", on in the dark look), shows the look in force
(System included) and a press sets the other one explicitly (cookie as for Light and Dark); System is chosen
in the Settings dialog. Animations (slide, spin, twinkle) are off under `prefers-reduced-motion`.

**Compact rail** (`pc:rail` = `compact`, `data-rail` on `<html>`, restored before first paint so
nothing jumps). From 769 px, at every width, the rail is one 56 px column of icons: icons centred,
items 44 px or more, the labels visually hidden but still the accessible names and shown as a tooltip
at the item's right on hover and on keyboard focus. The tooltip is our own
(`src/scripts/rail-tips.ts`): one `popover="manual"` element in the top layer, so the rail's `overflow`
does not clip it. It opens after 400 ms of hover (at once when moving from one item to the next) or at
once on keyboard focus, and closes on leaving, a press, a scroll of the rail (the tip of a focused item follows it instead),
collapsing or expanding, or Escape; touch never opens it. The item tooltips show only while the rail is compact. A pointer tints a
square around the icon there, as the label has no room for its highlight. `--rail-width` (tokens.scss) is 56 px in this mode,
so the content offset, the story cover and heading offset, the map's controls and the `sizes` of the grid images
(`sizes.ts`) all follow it; nothing else hard-codes the width (the album and story card `sizes` in
`lib/collection/sizes.ts` still assume the full rail). The rail's own box animates for 160 ms (none
under reduced motion); the content offset changes at once, so the grid reflows once. Toggles: a small
chevron button at the very bottom of the rail ("Collapse sidebar" / "Expand sidebar", with a tooltip in
both modes), the *Sidebar* row (Full / Compact) in the Settings dialog, a palette row ("Compact
sidebar" / "Full sidebar", hint `[`) and the `[` key (not while typing or in a dialog, and not on
phones, which have the bottom bar). The mobile bottom bar is unaffected and the sheet has no Sidebar
row.

**Bottom bar** (mobile) — fixed, 56 px + safe-area inset, opaque page background with a
hairline top border. Items: Timeline, Albums, Stories, Tags, Map, Search, Settings (small 12 px labels, 0.75 rem, so seven fit at 375 px). Settings opens the settings sheet.

**Settings panel.** The view preferences live in one panel, not inline in the rail. One content
component (`src/components/settings/settings-content.astro`), one dialog in the base layout
(so every page has it, the photo page included): centred from 769 px (max 520 px,
the shared dialog shell: radius, backdrop, shadow, header with a close button), a bottom
sheet below with a grip and a wide Close button. The sheet slides in from the bottom edge and can be dragged down from
anywhere on it while its content is at the top: past the middle, or with a flick, it closes, otherwise it goes back.
It is loaded on first use (`src/scripts/overlays/settings.ts`; only the overlay host is in
the initial load); changes apply immediately, there is no Save button.
Rows are label at the left, control at the right, in this order, under small uppercase muted
headings:

- **Appearance**: *Theme*, a three-option segmented control, System / Light / Dark (the rail's switch is the
  quick way between the last two; this row is the only place for System, and the only one on phones and
  the photo page). **System**
  removes the cookie and follows `prefers-color-scheme` live, also while the page is open; Light
  and Dark store the cookie (6 hours, as on paulbu.com). The palette's Settings group has a row
  for each of the three, the current one marked.
- **Grid**: *Grid size* (on the rail from 769 px, so the row is hidden in the dialog there; kept in the phone
  sheet and in the dialog of the photo page, which has no rail) (the three icons from the Figma "Mode Selectors": rounded square, empty =
  Large, split in two = Medium, mosaic = Small; the selected one is a raised plate, like the text segments), *Spacing*
  (see below) and *Group by month* (a switch, with the note "Applies to the timeline."). These are
  global preferences, so the dialog shows them on every page, also where there is no grid.
- **Navigation**: *Sidebar* (Full / Compact segmented control, dialog only), *Keyboard shortcuts*, a link-style row that closes the panel and opens the
  shortcuts dialog (the `?` key is shown at its right).

Opens from the **Settings** item in the rail's bottom group (sliders icon), the bottom bar's Settings item, the `s` key (focus not in a text field,
no other dialog open; `s` again or Esc closes), a "Settings" row in the palette (hint `s`) and a
settings icon button in the photo page's top-right group (the photo page has no rail; on mobile it
sits at the right end of the toolbar). Focus returns to the opener.

**Grid spacing.** `data-grid-gap` on `<html>` is the slider position, 0-4, meaning a base gap of 0,
2, 4, 8 or 12 px (default position 3 = 8 px). Each grid scale multiplies the base: small x1,
medium x2, large x3, so the default gives today's 8 / 16 / 24 px. On mobile small and medium use
the base capped at 8 px (x1), large uses x2. CSS derives `--gap` from `--gap-base`
(`src/styles/timeline.scss`); the row-height formula uses `--gap`, and the `sizes` attribute is
computed from the same mapping (`src/lib/grid/gap.ts`, unit-tested). Month headings and
section spacing do not change. The control is a native `<input type="range" min="0" max="4"
step="1">` styled to the site: thin track, white thumb (the switch knob's look), five CSS tick marks and no value labels,
44 px high, a visible "Spacing" label, `aria-valuetext` "8 px", live while dragging. The
timeline, album and results grids all follow it.

**Form controls** (`src/styles/control.scss`, sizes and radii from `tokens.scss`). One control height, 44 px
(`--control-height`), for segments, buttons, the switch and the slider's hit area. Radii come from the
tokens (`--radius-sm` 4 px, `--radius-control` 6 px, `--radius-panel` 8 px, `--radius-pill`), and a
control is always smaller than the panel it sits in. Control text is Nunito semibold in sentence case;
Dosis uppercase is for headings and navigation only. A segmented control is a group of native radio
buttons (one Tab stop, the arrow keys choose at once) drawn as a recessed track with the chosen segment as a neutral raised plate (`--surface-raised`, `--shadow-raised`), never a gold fill; the
slider thumb and the switch knob share one look (18 px, white in both themes, small shadow). Gold is
used here only for an ON switch. Secondary actions (Sign out, the sheet's Close) are outline buttons.
The link rows (Keyboard shortcuts, Sign in) end in a chevron.

## Timeline (`/`)

- Content column: starts at the rail, max-width 1400 px, padding 24 px (8 px mobile). On a window wider than the
  rail and the column together (from 1569 px with the full rail) the two are centred as one block:
  `--shell-inset` (tokens.scss) is the spare width at each side, `--content-start` the line where the column
  begins. The column is never centred on its own, so every page has the same 24 px gutter from the rail
  (`--content-padding`, `CONTENT_PADDING` in `src/lib/layout.ts`): the grids, the album and story lists, and
  the story heading and body. The story cover and the map span the whole window, under the rail.
- Photos newest first. With grouping on, one section per month: heading
  ("September 2026", Dosis 600, 1.25 rem, uppercase) followed by its grid. With grouping
  off the headings disappear and the grid is continuous.
- **Grid: justified rows in pure CSS.** Flex-wrap container; each item
  `flex: <ar> 1 calc(<ar> * var(--row-h))` with `--ar` set inline, so all photos in a row
  share one height and nothing is cropped; a growing `::after` keeps the last row from
  stretching. Square corners. No hover zoom or overlay.
  - The row height is derived from the grid's own width (container query units), so a
    target number **N of 3:2 landscape photos** always fits in a row:
    `--row-h: calc((100cqw - (N - 1) * gap) / (N * 1.5) * 0.98)`. A fixed pixel height
    does not work: when only one photo fits, it stretches to the full width.
  - Small: N = 6 desktop, 4 tablet, 3 mobile; gap 8 px by default (mobile 8 px).
  - Medium: N = 3 desktop, 2 tablet, 2 mobile; gap 16 px by default (mobile 8 px).
  - Large: one photo per row, at the left, width `min(100%, 85dvh * ar)`, gap 24 px by default
    (mobile 16 px).
  - The gaps follow the spacing setting (see "Grid spacing" under Shell).
  - Rows still differ in height (portrait photos, uneven fill); that is inherent to a
    CSS-only justified layout and accepted.
- Item: `<a href="/photo/<id>/">` containing one `<img>` with real `width`/`height`,
  `srcset` of the 400 / 800 / 1600 variants (true pixel widths), `sizes` matched to the
  current scale, `loading="lazy"` (first row eager, high fetch priority), background colour =
  the photo's average colour derived from its ThumbHash at build time.
- **Video in the grids** (the timeline, album and results; `src/lib/grid/video.ts`,
  `src/scripts/grid-scrub.ts`). A video is a tile like any other: its poster is the `<img>` and the link goes
  to its photo page.
  - **Badge**: a small dark pill at the bottom right, 8 px from the edges, with a play triangle and the
    duration (`0:42`, `1:02:03` from an hour on, tabular figures, 0.75 rem semibold). It is dark glass
    with light text and a faint light edge in both themes, so it reads on any poster. It is `aria-hidden`:
    the link's accessible name is "{alt or title}, video, 0:42" (`en.video.name`). The same badge
    (`.video-badge`, `src/styles/video-badge.scss`) is on the photo page's filmstrip and on the palette's
    photo rows (duration only, no triangle, smaller) and on a story's photo cells.
  - **Scrubbing** only with `(hover: hover) and (pointer: fine)`, only for a mouse (touch and pen never
    start it, so a phone fetches no sprite), and not with `prefers-reduced-motion: reduce`. One set of
    delegated `pointerover` / `pointerout` / `pointermove` listeners on the document (relatedTarget checks, so moving between the poster and
    the badge is not leaving) serves tiles added later by the timeline and by search. The sprite (3 x 3 frames,
    `data-sprite`) is fetched on the first hover and decoded; the poster stays until then. Then an overlay the
    size of the tile shows the cell under the pointer (nine equal slices of the tile's width, in reading
    order, `background-size: 300%` with percentage positions) and a 3 px accent line at the bottom edge shows
    how far in the pointer is. Both are added on hover and removed on leaving and on a back/forward cache
    restore; they are absolutely positioned, so nothing moves. A sprite that fails to load is not asked for again and the
    poster simply stays.
- **Progressive loading.** The HTML contains the newest 60 photos. The rest come from static
  per-year JSON files (`/data/timeline/<year>.json`, compact tuples) fetched as the visitor
  approaches the end, and are appended with the same markup function the build uses.
  Month sections use `content-visibility: auto`.
- **Loading failure.** When a year file cannot be fetched (network, a bad status) or decodes to
  nothing, a status line "Could not load more photos." with a "Retry" button appears at the end of
  the list (added only on failure, `role="alert"`: an always-present live region inside `<main>` would stop the modal dialogs from making it inert); nothing is retried behind the visitor's back, and the
  button loads on from where it stopped. The JSON decoders treat a file that is not a list, or of
  which no record can be decoded, as an error rather than an empty success (`src/lib/wire.ts`).
- **Deep link** (`/?at=<photoId>`). `src/scripts/timeline-loader.ts` loads year files, newest
  first, until the photo is on the page (everything newer is rendered with it, the grid stays
  continuous; with grouping off it works the same), scrolls it to the vertical middle of the window
  instantly once the layout has settled (off-screen months are size estimates until rendered, so
  it re-centres each frame until the photo stays put), and outlines it for 2 s with an accent
  outline drawn inside the item (a fade-out; reduced motion: the same outline, static). The date a
  photo id starts with (`20260910-dsc00454`) is not used to bound the search: the timeline is
  ordered by the EXIF capture time, which can disagree with the file name, so every year is tried
  before giving up, and nothing is rendered ahead of time for an id that is not found. An unknown
  id is ignored silently. The
  `at` parameter is removed with `history.replaceState` in every case, so a reload does not jump
  again.
- **Grid scale by gesture** (every page with the justified grid: timeline, album, results).
  Ctrl/Cmd + mouse wheel (a trackpad pinch arrives as ctrl + wheel) steps between the three stops
  (small, medium, large), one step per gesture however long it lasts: wheel distance accumulates to
  a threshold (60 px) and the gesture is spent until the wheel has been quiet for 250 ms.
  A two-finger pinch on touch works as in the photo apps: the grid grows and shrinks with the fingers
  around the point between them, is laid out anew at the next stop about half way there (so one
  pinch can go through all three), gives way only a little past the smallest and the largest, and
  glides to the exact size in 220 ms when a finger is lifted (reduced motion: at once). A short
  pinch, from a factor of 1.2, still goes one stop.
  The browser's page zoom is prevented only for these gestures over the grid (`touch-action:
  pan-x pan-y` on the grid; scrolling is untouched). The photo under the pointer (or in the
  middle of the screen, for keys) keeps its place: its viewport offset is restored by scrolling,
  once at once and again a frame later. Everything goes through the preferences module, so the
  segmented control and `localStorage` follow. The keys `1`, `2`, `3` choose small, medium, large
  when focus is not in an editable field and the palette is closed.

## Photo page (`/photo/<id>/`)

No navigation rail: the photo gets the whole viewport (`100dvh`).

Desktop / tablet:

```
[← Back] [search]  Old Port · 12 / 56      [zoom] [download] [copy link] [info]
[‹ zone]            photo (contain)            [zone ›]  │ info panel
                    filmstrip                            │ 340 px, when open
```

- **Photo**: fitted inside the free area, never upscaled beyond its pixels; `srcset`
  of every AVIF variant up to 2560 (400 / 800 / 1600 / 2560 for a full-size source; 4096 is for zoom only), high fetch priority, blurred ThumbHash
  placeholder behind it.
- **Previous / next** are real links (`rel="prev"` / `rel="next"`, one per direction) and the
  ← / → keys. On tablet and desktop each link is a large click zone: the whole empty stage on that
  side of the photo, full height from the toolbar to the filmstrip, never narrower than the
  stage's 72 px padding (a portrait photo leaves wide zones). The zone follows the photo box in
  CSS alone (`.main` is a size container, the same maths as the photo box); the 44 px arrow is
  its visual, semi-transparent at rest. Hover or keyboard focus: pointer cursor, the arrow fully
  visible and a very faint edge gradient in the text colour (theme aware, no transition under
  reduced motion). A click on the photo itself still zooms. The zones are hidden while zoomed and
  do not exist on mobile (bottom bar and swipe). `Esc` leaves the zoom, then the dim mode, then goes back; `i`
  toggles info. Which photos they lead to depends on the context.
- **Looping.** Previous and next wrap around in every sequence (the timeline, an album, a story,
  search results): next from the last photo goes to the first, previous from the first goes to
  the last, for the zones, the ← / → keys, the swipe and the warmed neighbours; the outline of
  the filmstrip jumps from the last photo back to the first (see Filmstrip). The static HTML
  wraps too. The link that
  wraps is named so: "Next photo — back to the first", "Previous photo — go to the last"
  (`stepLabel` in `src/lib/photo/neighbours.ts`). A sequence of one photo has no previous or
  next.
- **Context.** The URL stays canonical (`/photo/<id>/`, the `<link rel="canonical">` never has a
  parameter) and carries where the photo was opened from in `?in=`: `album:<id>`, `story:<id>`,
  `search:<encoded search query string>`; no parameter means the timeline. Links from album
  pages, story pages, search results and the palette's photo rows carry it. The page is static
  and renders the timeline neighbours; with `?in=` an inline script sets `data-context-pending`
  on `<html>` before first paint, which hides previous, next and the filmstrip (their space is
  kept), and `src/scripts/photo/context.ts` fetches the ordered photos (album: `/data/context/
  album/<id>.json`, oldest first as on the album page; story: `/data/context/story/<id>.json`,
  order of appearance, each photo once; search: `/data/search.json` filtered by the stored
  query) and rewrites previous / next, the filmstrip, Back, the position label and the warmed
  images, keeping `?in=` on every link. If the photo is not part of the context, the fetch fails
  or 2 s pass, the timeline neighbours are shown again, silently. While the context is pending
  the arrow keys do nothing.
- **Steps do not blink.** A step to another photo (a swipe, an arrow, a key, the filmstrip) stays in the same
  document: the neighbours' pages are fetched ahead, and the next one replaces the content once its
  photo and thumbnails can be painted (`src/scripts/photo/step.ts`). A real navigation makes Chrome on
  Android repaint its own bars. The address, the title and the history entry are those of the photo;
  the album's list is fetched once. Quick presses add up: an arrow pressed (or clicked) while a photo is on its way
  goes one further from that photo, which is then not shown; a held key waits for each photo. The arrows remain links: a new tab, a failed request or a newer
  build of the site opens the page the ordinary way. The new photo's title is announced.
- **Back** says "Back" and leads to the album, the story, the results page with its query
  restored, or the timeline (the accessible name says which: "Back to album Old Port"). Next to it
  a muted label shows the context and the place in it, "Old Port · 12 / 56" ("Search results ·
  3 / 40"); nothing for the timeline. Back goes through history, so the list's scroll position
  is kept, when the visitor came from that very page, however many photos they stepped through
  since (a trail of photo pages is kept in the history state and `sessionStorage`: Back goes back
  by the length of the trail); otherwise it is an ordinary link.
- **Copy link** copies the canonical URL and confirms in a live region ("Link copied", "Could not
  copy" when the clipboard refuses; the message clears itself after 2.5 s). The same button and
  script (`src/scripts/copy-link.ts`) are on the album and story pages.
- **Download** (between zoom and copy link) saves the file in a widely supported format: a photo's
  full-size JPEG (quality 80, the source's own pixels, only the date and credit in its metadata), a video's MP4.
  It is a plain same-origin link with the `download` attribute, `<a download="<id>.jpg|mp4" href="/media/…">`, so
  the browser saves it under that clean name, with no script and without JavaScript. Same round icon button as
  its neighbours (a tray with a down arrow, `download` in `src/lib/icons.ts`); its accessible name and tooltip
  carry the size, "Download JPEG, 1.3 MB" or "Download video, 17.6 MB" (decimal units, `formatBytes`). A private
  photo's link points into `/media/private/…`, which the login gate serves to a signed-in visitor and to a share's
  guest. See [Downloads](#downloads).
- **Filmstrip**: a fixed strip with a moving outline, 56 px high, in the context's order. It
  holds 7 photos on tablet and desktop and 5 on mobile (`STRIP_CAPACITY`,
  `STRIP_CAPACITY_MOBILE` in `src/lib/photo/strip.ts`). A sequence that fits shows all of it, the
  same on every photo page, and only the outline (the current photo, accent colour,
  `aria-current="page"`) moves; stepping on from the last photo jumps the outline back to the
  first slot. A longer sequence is cut into pages of `capacity` photos aligned to multiples of
  `capacity` from the start; the outline moves through the page, and stepping past its end
  shows the next page with the outline on its first slot (stepping back, the previous page with
  the outline on its last slot). The last page ends at the last photo, so it is always full;
  wrapping from the last photo shows the first page. The strip never centres on the current
  photo and never repeats one (`stripPage`). Paging depends on the capacity, so the markup has
  both lists (desktop and mobile) and CSS shows the one of the viewport: no layout shift, and
  the static timeline page is right without scripts.
- **Zoom.** A click or tap on the photo, `z` and the zoom button toggle between fit and 100% of
  the largest variant (4096 px; on a screen with a device pixel ratio of 2 that is half as large
  in CSS pixels, so the scale is `variant pixels / device pixel ratio / fitted width` and never
  more). The zoom starts at the pointer. `+`, `-` zoom in steps of 1.5, `0` resets, the mouse wheel
  and a trackpad pinch (ctrl + wheel) zoom around the pointer, a two-finger pinch does so on
  touch (the midpoint pans), a double-tap on touch toggles once (a second tap within 350 ms of a
  toggle is part of the same double-tap). Dragging with the mouse or one finger pans; the photo
  cannot be panned out of the window; the arrow keys pan while zoomed and move to the neighbour when not.
  `Esc` leaves the zoom first. Mouse cursor: zoom-in, grab, grabbing. When the zoom starts the
  4096 AVIF is loaded as a `<picture>` (the JPEG where AVIF is unsupported) and laid over the
  current image once decoded, which stays visible meanwhile; the maximum scale follows what was
  actually loaded. It is a CSS transform on the photo box (`translate` and `scale` about its
  centre), driven by pointer events, with a 220 ms ease that reduced motion removes. While
  zoomed `touch-action` is `none` on the photo, otherwise `pan-y`, so the page still scrolls
  vertically; previous / next (tablet and up) and the filmstrip are hidden; the info panel works
  (opening it changes the stage size and resets the zoom). The pure maths (clamp, anchored
  scaling, pan bounds, pinch) is in `src/lib/photo/zoom.ts`. The zoom button is not shown on
  mobile, where gestures do it.
- **A video** (`kind: "video"`; `photo-image.astro`, `src/scripts/photo/video.ts`). The poster is the same
  responsive `<picture>`, with the grid's duration badge (`.video-badge`, bottom right) and a real **Play**
  `<button>` over it: a 72 px (60 px on mobile) dark glass circle with a white triangle, a 3 px accent focus
  ring, labelled "Play video, 0:42" (`en.photo.playVideo`). The `<video>` (native `controls`, `playsinline`,
  `preload="none"`) has no `src` until playback is wanted: the click or key handler sets the first source
  (`mediaUrl`, so private and unlisted prefixes are in the path) and calls `play()` in the same gesture, then
  the player replaces the poster (`data-video-active` on the figure). Not one byte of the file is fetched
  before that, and neighbour warming fetches posters only. A file the browser cannot play brings the poster
  and the button back. After a pointer start the focus returns to the page (so the keys below work); after a
  keyboard start it goes into the player.
  - **Keys.** `Space` (registry token `space`, "Play or pause the video") plays and pauses when focus is not on
    a button, link, field, switch or the player itself, whose native controls keep their own keys (a focused
    button still activates on Space). `←` and `→` go to the neighbours as before unless focus is in the
    player (there they seek); `L` still dims; `Esc`, `I` as on a photo.
  - **No zoom.** No zoom button, no `z + - 0` keys, a click does not zoom. **Swipe** still works on touch
    (`video-swipe.ts`, the same `swipe.ts` machinery as the photo's gestures, set up apart from zoom): nothing
    is captured until the move is clearly horizontal, and a touch on the control strip (the bottom 64 px of
    the player) is never a swipe.
  - **Leaving.** `pagehide` pauses; a restore from the back/forward cache keeps the playhead and does not play
    again.
  - **Autoplay** ("Play videos automatically", the `videoAutoplay` preference, `data-video-autoplay`,
    `pc:video-autoplay`, off by default; a switch in a "Video" group of the settings panel; no palette row).
    On: the page attaches the source and calls `play()` muted and inline as it opens; if the browser refuses,
    the Play button stays. Turning the sound on in the player is remembered for the session
    (`sessionStorage` `pc:video-sound`) and applied on the next user gesture of the next video page, because
    a muted autoplay cannot start with sound; muting again is remembered too and applies to a manual Play.
    Never used in grids.
  - **Info panel.** Duration, size (the rendition's), sound ("Yes" or "No sound"); camera, lens and exposure
    only when the clip has them.
- **Dim mode** (`L`, as in Lightroom). `L` toggles between normal and **dim**. Dim: the page is
  about 80% black whatever the theme and the interface (toolbar, arrows, filmstrip, info panel)
  is at 20% opacity, back to full on hover or keyboard focus, still clickable; the copy message
  shows in full while it has text. Inside the page the colour tokens are those of a dark surface,
  so returning controls stay legible. Fade 200 ms, none under reduced motion. It is the `lights`
  preference (`normal` / `dim`, attribute `data-lights`, `pc:lights`, restored by the boot script
  and re-read after a bfcache restore), so it follows the visitor from photo to photo; a stored
  `off` from an earlier version is not a value any more and falls back to `normal`. Only the
  photo page reads it (the rules are scoped to `data-page="photo"` and to elements marked
  `data-lights-ui`). Zoom works in both states. `Esc`: leave the zoom, then the dim mode, then
  go back. It has no Settings control and no palette row.
- **Zoomed view is immersive.** While zoomed the photo is shown over the whole window, on an
  opaque backdrop in the page colour; the toolbar, arrows, filmstrip, info panel and the mobile
  bottom bar are hidden (also from the tab order). The stage keeps its size so the fitted box
  and the meaning of 100% do not change; pan bounds are the window. One round close button
  stays at the top right (safe-area aware) for pointer and touch; `Esc`, `z`, a click or tap on
  the photo and pinching back to fit also leave the zoom. The behaviour is the same on desktop
  and mobile.
- **Swipe** (touch, not zoomed): a horizontal swipe on the photo moves it with the finger
  (resisting where there is no photo in that direction) and releases to the next or previous photo of the context
  when it covers a quarter of the width or is a flick (0.5 px/ms, at least 40 px); otherwise it
  springs back. The neighbour comes in beside the photo, 16 px apart, at the size and place its own page gives it:
  the image itself when it is already loaded (it is fetched in idle time), before that its thumbnail on its colour
  (`[data-neighbour]`, `src/scripts/photo/warm.ts`). Vertical movement is left to the browser, so the page scrolls (info open on
  mobile).
- **Info panel** — a typographic column, no boxes. Small uppercase muted labels, values in
  body type, tabular numerals. Order: title (falls back to the formatted date), description,
  date and time, file name, album, tags, location (place names, coordinates, link to
  OpenStreetMap), technical (pixel size, camera, lens, `70 mm · ƒ/4 · 1/160 s · ISO 5000`).
  Rows without data are not rendered. A round "×" button (the toolbar's icon-button style,
  accessible name "Hide photo info") sits in the top right corner, level with the first line of
  the title, on desktop and mobile; it closes the panel through the same preference as the info
  toggle and moves the focus to the toggle. Hidden without JavaScript.
  **Animation.** Showing and hiding (the `i` key, the toggle and the close button alike) takes
  220 ms with ease-out and nothing extra is downloaded. Tablet and desktop: the panel slides in
  from the right (out to the right on hide) while the photo box morphs to the narrower stage, with
  a same-document view transition around the preference change (`photo-fit` and `info-panel` are
  named only while it runs; the cross-document `photo-hero` is not touched); without the API the
  panel changes at once. Mobile: the panel fades and rises 12 px into place (CSS animation; hiding
  is immediate). Reduced motion, and a zoomed photo, change the panel without animation.
- Mobile: bottom bar with previous, info, download, copy link, next. With info closed the photo is
  vertically centred; with info open the photo sits at the top and the info flows below it
  as a normal scrolling page.
- Head: title, description, canonical, `og:image` = the JPEG variant (absolute URL).
- **Thumbnail transition.** Navigating between a grid page (timeline, album, story, results)
  and the photo page morphs the thumbnail into the photo's main image and back, with the
  cross-document view transitions that are enabled globally. An inline script in the head
  (deferred scripts would miss `pagereveal`) listens to `pageswap` on the old page and
  `pagereveal` on the new one and gives `view-transition-name: photo-hero` to exactly one element
  at navigation time: the thumbnail of the opened photo (only when it is on screen) or the main
  image; the name is removed when the transition ends or when the page comes back from the
  back/forward cache. Between photos nothing morphs. Without the events or with reduced motion
  the script does nothing, and it keeps the console clean of one known browser rejection (see
  architecture.md, "View transitions and zoom").

## Album list (`/albums/`) and story list (`/stories/`)

Same page, same cards, newest first. Content column as on the timeline. Grid of cards, 3 per
row on desktop, 2 on tablet, 1 on mobile, gap 20 px (on mobile 8 px, the margin at the edge of the screen). A card is the cover photo cropped to 3:2
(`object-fit: cover`, square corners) with a translucent plate along its bottom edge (white 70%
in light theme, dark 60% in dark) holding the centred bold text `Title / Place / 2026-06-04`;
a long text wraps, the date never breaks. The place is omitted when the file has none. The
whole card links to the page. Without entries the page shows one sentence. No grid controls.

## Tag list (`/tags/`) and tag (`/tag/<id>/`)

The list is the album list with cards half as wide: 6 per row on desktop, 4 on tablet, 2 on mobile, gap
12 px (on mobile 8 px too), a lower plate with `tag / number of photos` in the small text size, in alphabetical order. The
cover is the photo marked for the tag ([photo-export.md](photo-export.md#the-cover-of-a-tag)), else the newest one with it.

A tag's page is an album page with less: the back link ("Tags"), the tag as the heading, the copy link button and
the photo grid, newest first. Photos open with `?in=tag:<id>`, so previous, next and Back stay with the tag. Under
the heading, **Combine with** lists the tags that some (not all) of these photos also have, with the
number of photos, most first: each leads to the results for both tags. The first 10 are shown, 5 on mobile;
a "Show all N" button after them opens the whole list and becomes "Show fewer". The label is at the top edge of the
tags on their left, on mobile above them. Without JavaScript all the tags show.

## Album (`/album/<id>/`)

A back link sits above the heading, left-aligned with it: an arrow and the list's name ("Albums",
accessible name "Back to albums"), Dosis uppercase 0.875 rem in the secondary text colour, full
colour on hover and focus, a 44 px hit area that takes no extra height from the page (negative
margins). It is a real link to `/albums/`; when the visitor came from `/albums/` it goes back
through history (the list keeps its scroll position), otherwise it follows the link
(`src/scripts/collection-back.ts`). Esc does the same.
Heading `Title / Place / date` (Dosis, bold, 1.5 rem), the subtitle, the description (max
900 px, body type), then the photos oldest first in the timeline's justified grid (same markup,
styles and scale controls, no month headings). A copy-link icon button (the photo toolbar's icon
and behaviour, copies `/album/<id>/`) sits right of the heading, its confirmation beside it, and then the
**Download all** button ([Downloads](#downloads)); on a narrow screen the buttons go below a long heading. Photos link to `/photo/<id>/?in=album:<id>`. Head: title,
description (subtitle, else the start of the text, else a photo count), `og:image` = cover JPEG.

## Story (`/story/<id>/`)

- **Cover**: spans the whole window width, with the rail lying over it; 75 dvh (60 dvh on mobile), `object-fit: cover`.
  The heading `Title / Place / date` (2.5 rem) and the subtitle sit at its top edge over a
  pinstriped veil in the page colour that fades out downwards (no box). Where scroll-driven
  animations are supported, the heading and veil stay pinned to the top of the window and fade
  to transparent over the first 50 dvh of scrolling; elsewhere they scroll with the cover.
  The same back link as on the album ("Stories", to `/stories/`) sits above the title, left-aligned
  with it; like the copy-link button it stays clickable while the band is visible and fades with it.
  Esc goes back as on the album.
  The copy-link button (copies `/story/<id>/`) sits right of the title: the band lets pointer
  events through, the button does not, it fades with the band and becomes unreachable
  (`visibility: hidden`) at the end of the fade. **Download all** ([Downloads](#downloads)) follows it
  in the same way (it has a plate of its own over the cover).
- **Body**: column of at most 1360 px, 64 px between blocks. *Prose* blocks (max 900 px) use the
  site's content typography (body 1.1 rem). A *layout* block is rows of photos and an optional
  text column; cell widths are the percentages from the index, 16 px gap, row centred, text
  vertically centred beside the photos. Above the text a small caption `12:04 / 43.6470° N,
  51.1540° E` (time and coordinates of the block's first photo, missing parts omitted) with a
  short accent underline. The two parts are links, with the " / " between them plain text: the time
  leads to that photo's place in the main timeline (`/?at=<photoId>`, see "Deep link" under
  Timeline; accessible name "Show in timeline: 16:22"), the coordinates to the map centred on it
  (`/map/?photo=<photoId>`; "Show on map: 52.5208° N, 13.4094° E"). They are quiet links: the
  caption's muted colour, underlined on hover and keyboard focus only, the accent bar stays.
- **Mobile**: every row stacks, photos full width, then the text.
- Photos use the 400-2560 px variants with `sizes` derived from their width share and link to
  `/photo/<id>/?in=story:<id>`. The photo page's "Album"/"Story" row links back by title.

## Search: command palette and results (`/search/`)

**Palette.** A modal dialog available on every page (the photo page included). It opens with
Cmd+K (macOS) or Ctrl+K (other systems), with `/` when focus is not in an editable field, and
from the Search item of the rail / bottom bar and the search button next to Back on the photo
page (plain links to `/search/` without JavaScript). It closes with Esc (the first Esc clears
a typed query, the next closes), a backdrop click, the close button (touch and narrow
screens) or by choosing a row. Focus goes to the input and returns to the previous element;
the page behind is inert and does not scroll; the photo page's own keys (arrows, Esc, `i`) do
not act while it is open.

Layout: desktop, a centred panel (max 640 px, centred in the window within 2 px at 1280, 1440 and 1920 px: equal insets and automatic margins, plus half of the scroll-lock gutter where scrollbars take space, 12 vh from the top, at most 640 px or 80 vh tall), small radius, dimmed and blurred backdrop; mobile, a full-width sheet from
the top that follows the visual viewport (so the on-screen keyboard does not cover the
list), rows at least 44 px. A large borderless input with an "ESC" chip (hidden on touch,
where a close button takes its place); below it a scrolling list of groups, each with a small
uppercase muted heading and icon, rows in uppercase Dosis with a muted count ("× 12") at the
right, the active row with a soft grey fill and an accent marker on its left edge. Photo rows
(which open the photo in the context of that search, so previous and next stay among the matches)
have a 40 px thumbnail, the title (or date) and the date. Reduced motion removes the fade.

Groups, in order (empty groups are omitted): **Photos** (only while typing: up to 8 matches
by title, description, tags, album or story title, place and file name, prefix matches first,
then "See all N photos for “…”"); **Pages** (Timeline, Albums, Stories, Tags, Map, All photos);
**Recents** (the last 5 choices that led to the results page, kept in `localStorage` under
`pc:search-recents`, with a Clear row); **Dates** (years, plus month rows when a typed word
starts a month name); **Albums**; **Stories**; **Places** (countries, then cities); **Tags**;
**Cameras**; **Lenses**; **Settings** ("Settings" with an `s` hint, theme System/Light/Dark, grid scale small/medium/large, date grouping, compact/full sidebar with a `[` hint, and "Keyboard shortcuts" with a `?` hint; ten rows, never folded behind "Show all", the current ones marked),
the settings run in place through the preferences module and leave the palette open, while "Settings" and "Keyboard shortcuts" close it and open their dialog. Long groups show
six rows and a "Show all N …" row that expands them in place. Typing filters every group (case-
and diacritics-insensitive, every word must match, prefix matches above substring matches);
nothing found shows "Nothing found". Choosing a facet row opens `/search/` with that filter;
on the results page the palette refines the current search (counts are within it, choices it
already has are not offered, and a choice keeps the other filters). Arrow keys move across
groups and wrap, Home and End jump to the first and last row (when the caret is already at
that end of the text), Enter chooses, Cmd/Ctrl+Enter opens a link row in a new tab, hovering
moves the active row. ARIA: the input is a combobox (`aria-controls`, `aria-activedescendant`)
for a listbox, groups are `role="group"` labelled by their heading, rows are options named
with their count in words ("Berlin, 9 photos"), and a live region reads the number of results.
The data (`/data/search.json`, `/data/palette.json`) is fetched on the first opening; a short
"Loading" message shows meanwhile and a failure shows a retry button.

**Several tags at once.** Choosing a tag does not leave the palette: the tag becomes a removable chip under the
field (with the filters of the results page, when it is opened there), the text is cleared, and the list
starts with "Show N photos", followed by the tags that photos with all the chosen ones also have. More
tags narrow it further; Enter on the first row opens the results. Backspace in the empty field takes back the last
chip. Once a tag is chosen, typing lists matching tags above photos.

**Results page.** A sticky bar at the top shows the current search as removable chips
(`“bar”`, `September 2026`, `Tag: evening`, `Country: …`, `City: …`, `Camera: …`,
`Lens: …`), a "Clear all" action and a "Refine" button that opens the palette. Removing a chip
or clearing changes the URL (a new history entry) and the results. Below it: a result count
in an `aria-live` region, the row **Combine with** of the tag page (once something is searched for; a tag there is
added to the search) and the results in the justified grid (newest first, no month
headings, same item markup and scale control as the timeline). With no parameters every photo
is shown with a line that names the shortcut. All parameters combine with AND; at most 200
results are rendered, "Show more" adds the next 200. The state lives in the URL
(`?q=bar&tags=bar,evening&year=2026&month=9&country=Germany&city=Berlin&camera=…&lens=…`;
`month` needs `year`; unknown parameters are ignored) and is restored on load and on
`popstate`. Without JavaScript the page says that search needs JavaScript. The photo page's
info panel links camera, lens, city and country to the matching results, and tags to their pages.

## Map (`/map/`)

Fills the whole window (above the bottom bar on mobile). The rail keeps its place and lies over the map
on three islands, one for each group (Search; the sections; the controls): the page colour at 88%, blurred
behind, 12 px radius, a hairline border and a soft shadow, so the labels read over any tile. The map shows
and can be dragged between them (`fullBleed` of `app-layout.astro`). The zoom buttons stand where other pages'
content starts, and the first view, the zoom to a cluster, a popup and a marker focused by keyboard
all keep the markers clear of the rail. Leaflet
with OpenStreetMap tiles and the attribution in the corner. Markers are 48 px square
cover-cropped thumbnails with a 2 px border in the page colour; photos whose projected positions
fall in the same 64 px cell at the current zoom form a cluster that shows the newest photo and a
count badge (re-clustered on every zoom; only the markers inside the viewport plus half its size on each side exist as elements, and panning adds and removes them). A photo marker opens `/photo/<id>/`; a cluster zooms to
its bounds, or, when its photos share coordinates or the map is at maximum zoom, opens a popup of
12 thumbnails and a "Show N more" button that adds the next 12 until every photo of the spot is
listed. The map and the markers are keyboard focusable (markers carry an
`aria-label`). `/map/?photo=<id>` centres on that photo at zoom 17 and outlines its marker (it is
never folded into a cluster). Clusters whose centres are less than 16 px apart are merged
(a grid cell border can split photos that sit right next to each other), so markers never stack:
at maximum zoom such photos open as the popup list. The photo page's location row has "Show on map" next to the
OpenStreetMap link. Without coordinates the page says so; without JavaScript it asks for
JavaScript. Controls and the popup follow the theme tokens; tiles are not filtered in dark mode.

## Keyboard shortcuts

A modal sheet titled "Keyboard shortcuts" lists every shortcut the site has, in groups: Global,
Timeline and grids, Album and story, Photo, Zoom, Search palette, Map. Each row has the description at the left
and the keys at the right as `<kbd>` chips: keys pressed together sit side by side (⌘ K),
alternatives are separated by "or"; Cmd is shown as ⌘ on Apple platforms and as Ctrl elsewhere
(the same detection as the palette). The groups of the current page come first (photo page: Photo,
Zoom; grids and albums: Timeline and grids; albums and stories: Album and story; map: Map), the rest follow in registry order. Two columns of
groups from 769 px, one below; the panel scrolls inside when it is taller than the window.

- **The registry is the single source of truth.** `src/lib/shortcuts/registry.ts` holds the
  groups, key tokens and dictionary keys of every shortcut; the dialog is built from it and the
  overlay triggers derive their `aria-keyshortcuts` from it. Add an entry with every new shortcut, remove it with
  the handler. `registry.test.ts` fails on duplicate ids or missing dictionary strings, and
  `tests/hotkeys-drift.test.ts` on a shortcut without its handler or a handler without its entry.
  Labels and `aria-keyshortcuts` that name a key ("Settings (S)", the rail toggle) are derived
  from the registry too.
- **Independent of the keyboard layout.** A key matches by the character it types (`event.key`).
  When that fails and the key is one character outside ASCII (Russian, Ukrainian, Greek, Hebrew
  layouts), the physical key (`event.code`) is compared with the US-layout position of the
  shortcut's key, so `L` works on the physical L key while the layout is Russian, and Cmd/Ctrl K
  on the physical K key. The table is `physicalKey` in the registry (letters, digits, `[ ] / - =`
  and a few more; `?` is Shift+Slash, which a Russian layout types as `?` anyway). An ASCII
  key is never second-guessed: on AZERTY the physical Q key types "a" and fires nothing bound to
  "q". Modifiers are matched exactly as before.
- **One policy for every key** (`src/lib/shortcuts/match.ts`, applied by the dispatcher in
  `src/scripts/hotkeys.ts`). A shortcut never fires: while text is being composed (IME); when
  the event was already handled (`defaultPrevented`); when the focus is in a field that takes text
  (text inputs, textarea, select, contenteditable), unless the combination has a modifier
  (Cmd/Ctrl K still closes the palette from its input); with other modifiers than the ones it
  declares (Ctrl, Cmd or Alt held turns a plain key into no shortcut; Shift is part of the key for
  symbols like `?` and `+`; AltGraph, which some layouts report as Ctrl+Alt, counts as none); or
  off the page kinds it declares. While an overlay is open only the toggle of that overlay fires
  (and shortcuts that declare that overlay as their scope), the page's keys stand back. A
  non-text control with the focus (slider, switch, checkbox, button) does not stop a key.
  Shortcuts that widgets own (the palette's list, Leaflet's map keys) are marked as such in the
  registry and left to them.
- **Consequences of the one policy.** `?`, `/`, `1`-`3`, `i`, `l`, the arrows, `z`, `+`, `-`, `0` and Esc on
  the photo page also work with a slider, switch or checkbox focused (in practice the only such
  controls are in the settings dialog, where nothing but `s` fires); the grid keys and the photo
  page's keys stand back while text is composed; `/` and `[` typed with AltGraph work on layouts that
  need it; `?` with a plain Alt held does not fire; `/` with the palette open and the focus outside its
  input closes it. `aria-keyshortcuts` of the Search triggers lists both ways ("Meta+K /"), and the
  "Keyboard shortcuts" row inside the settings dialog says it opens a dialog (`aria-haspopup`,
  `aria-keyshortcuts="?"`).
- **Esc on an album or a story** (group "Album and story", page kinds `album` and `story`) goes back
  to the list like the page's back link; on the lists and the timeline it does nothing, and over an
  open dialog it only closes the dialog. The album is a grid page too: the grid keys and gestures
  apply to the kinds in `GRID_KINDS` (`grid`, `album`).
- **Settings** has its own key, `s` (Global group), described under "Settings panel".
- **Opens** with `?` (matched as the character, so it works on every layout) when focus is not in
  an editable field and no other dialog is open; `?` again or Esc closes it, as do the backdrop
  and the close button. Also from the Settings panel (the rail has no button for it), from an icon button in the photo page's top-right group (tooltip and name "Keyboard shortcuts
  (?)") and from the palette's Settings group. The photo page's button is hidden without JavaScript and on
  `(hover: none)`; the bottom bar and the settings sheet do not have one.
- **Dialog behaviour.** A native dialog loaded on first use, styled like the palette (radius,
  backdrop, shadow, Dosis headings, Nunito text). Focus is trapped and returns to the opener, the
  page is inert, and while it is open the photo page's keys, grid gestures and the palette
  shortcuts do nothing (`data-overlay` on `<html>` names the open overlay, see "Overlays" in
  architecture.md).

## Downloads

**One file** (photo page): see the Download button above.

**Download all** (album and story pages, the album's and the story's unlisted sections too): a round icon
button like the copy-link button and right of it (accessible name "Download all"; while it works it widens
into a pill whose label is the progress), a tooltip with the number of files and the
total ("12 files, 344 KB"). It builds ONE ZIP in the browser of everything the visitor can see on that page: photos as
their full JPEG, videos as their MP4, in the page's order (an album oldest first; a story in the order of its text,
each photo once), named `NN-<id>.jpg|mp4` (two digits, three from a hundred files) inside a folder named after the album's or story's
id; the archive is `<id>.zip`. What the visitor can see decides what is in it: on the public site public items
only, behind the login gate everything the signed-in visitor sees, in a share the shared item's. The page does not carry the list: a
data file per collection (`/data/downloads/album/<id>.json`, `story/<id>.json`, `u/<slug>.json`, see
[architecture.md](architecture.md#56-wire-formats)) is fetched when the button is clicked.

- **Writing.** Where the browser has `showSaveFilePicker` (Chromium) it asks where to save and writes
  the archive to that file as the files arrive, so memory stays flat whatever the size. Elsewhere (Safari, Firefox) the
  pieces are collected into a Blob and saved through a link when the last file is in: a big archive
  then needs that much memory. At most three files are requested at a time (the one being written and two ahead), and a file is
  read only when its turn comes, so a slow disk holds the network back. The archive is STORED (JPEG and MP4 do not compress) with
  CRC-32, UTF-8 names and ZIP64 records where a size or an offset reaches 4 GiB or there are more than 65,535 entries
  (`src/lib/download/zip.ts`).
- **States** (one component, `src/components/download/download-all.astro`, one script, `src/scripts/download-all.ts`):
  *idle*, the button. *Preparing* ("Preparing…", Cancel) while the list is fetched. *Confirm*, only when the total is
  above 500 MB: a line "12 files, 1.2 GB. Download?" with "Download" and "Cancel", nothing is requested before the
  answer. *Working*: the button is the progress, its label "Downloading 12 of 48 · 35 MB" (files in the archive, bytes written) and an accent fill growing
  from the left with the bytes (`scaleX`, 200 ms linear; none under reduced motion), a "Cancel" button beside it; Cancel aborts every request
  (`AbortController`) and, with a picker, discards the file; focus moves to Cancel and back to the button when it ends. A message
  follows in the live region and clears itself after 6 s: "Done · 48 files, 35 MB", "Download cancelled", or an error that stays
  until the next try ("Could not get the list of files", "Could not download 07-<id>.jpg" for the first file the
  server refuses, "Could not save the archive"). A visitor who closes the file picker is left as they were. The button
  is hidden without JavaScript (the photo page's link works without it). The page leaving into the back/forward cache cancels.
- Needs the files to be same-origin (`PUBLIC_MEDIA_BASE` is `/media`): a cross-origin base would make the browser ignore the
  `download` attribute and CORS would block the archive's fetches.

## End-to-end tests

`e2e/` holds Playwright Test specs (Chromium desktop at 1440 x 900 and a 375 x 812 touch project,
`mobile-chrome`) that run against a production build of a synthetic content set (see
[development.md](development.md#run-the-tests)), served by `astro preview` on port 4400. One focused
spec per flow: timeline loading, keyboard shortcuts dialog, the settings panel (every control, spacing
per scale, persistence), the compact rail, the timeline deep link and story caption links, photo
navigation with Back restoring scroll, album and story context, search palette and results, zoom, map,
swipe, downloads (the photo button, the ZIP of an album and a story with and without a file picker, progress, Cancel, the 500 MB question, errors, signed in and as a share's guest), back/forward cache restore, no horizontal overflow and no console errors on every page type.
OpenStreetMap tiles are answered by the shared fixture and any other non-local request fails the
test. A WebKit smoke project covers the dialog, focus, preference and zoom flows. No screenshots or
baselines are kept.
