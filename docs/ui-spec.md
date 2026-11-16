# UI specification — shell, timeline, photo page, albums, stories

Shell, timeline, photo page, albums, stories, search and map. Stage 2 of [architecture.md](architecture.md#delivery-stages). Sources: Figma "Design" page
(visual style), wireframes in [wireframes/](wireframes/) (structure), paulbu.com (brand),
Samsung Gallery and photos.sambecker.com (minimalism). UI language: English; every string
comes from `src/i18n/en.ts`.

## Principles

- Photos are the interface. No cards, shadows, glass panels or decorative borders around
  content. The brand (gold `--color-accent`, pinstripes, Dosis, skewed parallelogram) lives
  in the navigation only.
- State that changes layout is stored on `<html>` as data attributes and applied by CSS:
  `data-color-scheme`, `data-grid-scale` (`small` | `medium` | `large`),
  `data-date-grouping` (`on` | `off`), `data-info-panel` (`open` | `closed`).
  An inline head script restores them before first paint (no flash); controls only flip the
  attribute and persist it. Theme is persisted in the `color-scheme` cookie (shared with
  paulbu.com), the rest in `localStorage` (`pc:grid-scale`, `pc:date-grouping`,
  `pc:info-panel`). Defaults: system theme, `medium`, grouping `on`, info panel `closed`.
- Works without JavaScript for reading: pages are static HTML with real links.
- Accessibility: WCAG A at least — landmarks, visible focus (2 px accent outline),
  keyboard access to every control, `alt` on every image, hit targets ≥ 44 px on touch.
- Breakpoints (from `variables.scss`): mobile < 769 px, tablet 769–1215 px, desktop ≥ 1216 px.

## Shell

**Navigation rail** (tablet and desktop) — fixed to the left edge, full height, subtle
diagonal pinstripe background as on paulbu.com / the Figma header.

- Desktop: 168 px wide, icon with the label to its right. Tablet: 80 px wide, label under
  the icon.
- Three vertical groups, as in the wireframe: top (reserved for Search), middle (sections),
  bottom (view controls). Only destinations that exist are rendered: today the middle group
  is **Timeline**, **Albums**, **Stories** and **Map**, and the top group holds **Search**; the detail pages of a section keep it highlighted.
- Item: line icon (24 px, 2 px stroke, `currentColor`) + label in Dosis 600, uppercase,
  slight letter-spacing. Active item: gold skewed parallelogram behind it, text near-black in
  both themes (as the active tab in Figma). Hover: accent underline that grows; no movement.

**Bottom bar** (mobile) — fixed, 56 px + safe-area inset, opaque page background with a
hairline top border. Items: Timeline, Albums, Stories, Map, Search, Settings (small 10 px labels so six fit at 375 px). Settings opens a sheet with the view controls.

**View controls** (rail bottom group; settings sheet on mobile):

- **Grid scale** — three-option radio group using the Figma "Mode Selectors" icons (rounded
  square: empty = Large, split in two = Medium, mosaic = Small); the selected one is filled
  gold. Shown only on pages that have a grid.
- **Date grouping** — toggle button; shown on the timeline only (no other grid has month headings).
- **Theme** — toggle between light and dark (sun / moon icon and the word "Light" / "Dark").

## Timeline (`/`)

- Content column: left offset = rail width, max-width 1400 px, padding 24 px (8 px mobile).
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
  - Small: N = 6 desktop, 4 tablet, 3 mobile; gap 8 px (mobile 4 px).
  - Medium: N = 3 desktop, 2 tablet, 2 mobile; gap 16 px (mobile 4 px).
  - Large: one photo per row, centred, width `min(100%, 85dvh * ar)`, gap 24 px.
  - Rows still differ in height (portrait photos, uneven fill); that is inherent to a
    CSS-only justified layout and accepted.
- Item: `<a href="/photo/<id>/">` containing one `<img>` with real `width`/`height`,
  `srcset` of the 400 / 800 / 1600 variants (true pixel widths), `sizes` matched to the
  current scale, `loading="lazy"` (first row eager, high fetch priority), background colour =
  the photo's average colour derived from its ThumbHash at build time.
- **Progressive loading.** The HTML contains the newest 60 photos. The rest come from static
  per-year JSON files (`/data/timeline/<year>.json`, compact tuples) fetched as the visitor
  approaches the end, and are appended with the same markup function the build uses.
  Month sections use `content-visibility: auto`.

## Photo page (`/photo/<id>/`)

No navigation rail: the photo gets the whole viewport (`100dvh`).

Desktop / tablet:

```
[← Back]                                   [copy link] [info]
[‹]                 photo (contain)                  [›]  │ info panel
                    filmstrip                            │ 340 px, when open
```

- **Photo**: fitted inside the free area, never upscaled beyond its pixels; `srcset`
  800 / 1600 / 2560 (4096 is for zoom only), high fetch priority, blurred ThumbHash
  placeholder behind it.
- **Previous / next** follow timeline order (previous = newer, next = older): real links,
  icon buttons at the left and right edges; ← / → keys. `Esc` goes back, `i` toggles info.
- **Back** links to `/`; when the visitor came from the timeline it goes back in history so
  the scroll position is kept.
- **Copy link** copies the canonical URL and confirms in a live region.
- **Filmstrip**: the current photo with three neighbours on each side (two on mobile),
  56 px high, current one outlined in the accent colour.
- **Info panel** — a typographic column, no boxes. Small uppercase muted labels, values in
  body type, tabular numerals. Order: title (falls back to the formatted date), description,
  date and time, file name, album, tags, location (place names, coordinates, link to
  OpenStreetMap), technical (pixel size, camera, lens, `70 mm · ƒ/4 · 1/160 s · ISO 5000`).
  Rows without data are not rendered.
- Mobile: bottom bar with previous, info, copy link, next. With info closed the photo is
  vertically centred; with info open the photo sits at the top and the info flows below it
  as a normal scrolling page.
- Head: title, description, canonical, `og:image` = the JPEG variant (absolute URL).

## Album list (`/albums/`) and story list (`/stories/`)

Same page, same cards, newest first. Content column as on the timeline. Grid of cards, 3 per
row on desktop, 2 on tablet, 1 on mobile, gap 20 px. A card is the cover photo cropped to 3:2
(`object-fit: cover`, square corners) with a translucent plate along its bottom edge (white 70%
in light theme, dark 60% in dark) holding the centred bold text `Title / Place / 2026-06-04`;
a long text wraps, the date never breaks. The place is omitted when the file has none. The
whole card links to the page. Without entries the page shows one sentence. No grid controls.

## Album (`/album/<id>/`)

Heading `Title / Place / date` (Dosis, bold, 1.5 rem), the subtitle, the description (max
900 px, body type), then the photos oldest first in the timeline's justified grid (same markup,
styles and scale controls, no month headings). Photos link to `/photo/<id>/`. Head: title,
description (subtitle, else the start of the text, else a photo count), `og:image` = cover JPEG.

## Story (`/story/<id>/`)

- **Cover**: full-bleed to the right of the rail, 75 dvh (60 dvh on mobile), `object-fit: cover`.
  The heading `Title / Place / date` (2.5 rem) and the subtitle sit on a semi-transparent
  pinstriped band over its upper part (light: white 72%, dark: navy 68%).
- **Body**: column of at most 1360 px, 64 px between blocks. *Prose* blocks (max 900 px) use the
  site's content typography (body 1.1 rem). A *layout* block is rows of photos and an optional
  text column; cell widths are the percentages from the index, 16 px gap, row centred, text
  vertically centred beside the photos. Above the text a small caption `12:04 / 43.6470° N,
  51.1540° E` (time and coordinates of the block's first photo, missing parts omitted) with a
  short accent underline.
- **Mobile**: every row stacks, photos full width, then the text.
- Photos use the 400-2560 px variants with `sizes` derived from their width share and link to
  `/photo/<id>/`. The photo page's "Album"/"Story" row links back by title.

## Search: command palette and results (`/search/`)

**Palette.** A modal dialog available on every page (the photo page included). It opens with
Cmd+K (macOS) or Ctrl+K (other systems), with `/` when focus is not in an editable field, and
from the Search item of the rail / bottom bar and the search button next to Back on the photo
page (plain links to `/search/` without JavaScript). It closes with Esc (the first Esc clears
a typed query, the next closes), a backdrop click, the close button (touch and narrow
screens) or by choosing a row. Focus goes to the input and returns to the previous element;
the page behind is inert and does not scroll; the photo page's own keys (arrows, Esc, `i`) do
not act while it is open.

Layout: desktop, a centred panel (max 640 px, 12 vh from the top, at most 640 px or 80 vh tall), small radius, dimmed and blurred backdrop; mobile, a full-width sheet from
the top that follows the visual viewport (so the on-screen keyboard does not cover the
list), rows at least 44 px. A large borderless input with an "ESC" chip (hidden on touch,
where a close button takes its place); below it a scrolling list of groups, each with a small
uppercase muted heading and icon, rows in uppercase Dosis with a muted count ("× 12") at the
right, the active row with a soft grey fill and an accent marker on its left edge. Photo rows
have a 40 px thumbnail, the title (or date) and the date. Reduced motion removes the fade.

Groups, in order (empty groups are omitted): **Photos** (only while typing: up to 8 matches
by title, description, tags, album or story title, place and file name, prefix matches first,
then "See all N photos for “…”"); **Pages** (Timeline, Albums, Stories, Map, All photos);
**Recents** (the last 5 choices that led to the results page, kept in `localStorage` under
`pc:search-recents`, with a Clear row); **Dates** (years, plus month rows when a typed word
starts a month name); **Albums**; **Stories**; **Places** (countries, then cities); **Tags**;
**Cameras**; **Lenses**; **Settings** (theme, grid scale small/medium/large, date grouping),
which run in place through the preferences module and leave the palette open. Long groups show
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

**Results page.** A sticky bar at the top shows the current search as removable chips
(`“bar”`, `September 2026`, `Tag: evening`, `Country: …`, `City: …`, `Camera: …`,
`Lens: …`), a "Clear all" action and a "Refine" button that opens the palette. Removing a chip
or clearing changes the URL (a new history entry) and the results. Below it: a result count
in an `aria-live` region and the results in the justified grid (newest first, no month
headings, same item markup and scale control as the timeline). With no parameters every photo
is shown with a line that names the shortcut. All parameters combine with AND; at most 200
results are rendered, "Show more" adds the next 200. The state lives in the URL
(`?q=bar&tags=bar,evening&year=2026&month=9&country=Germany&city=Berlin&camera=…&lens=…`;
`month` needs `year`; unknown parameters are ignored) and is restored on load and on
`popstate`. Without JavaScript the page says that search needs JavaScript. The photo page's
info panel links tags, camera, lens, city and country to the matching results.

## Map (`/map/`)

Fills the content area (full height next to the rail, above the bottom bar on mobile). Leaflet
with OpenStreetMap tiles and the attribution in the corner. Markers are 48 px square
cover-cropped thumbnails with a 2 px border in the page colour; photos whose projected positions
fall in the same 64 px cell at the current zoom form a cluster that shows the newest photo and a
count badge (re-clustered on every zoom). A photo marker opens `/photo/<id>/`; a cluster zooms to
its bounds, or, when its photos share coordinates or the map is at maximum zoom, opens a popup of
up to 12 thumbnails. The map and the markers are keyboard focusable (markers carry an
`aria-label`). `/map/?photo=<id>` centres on that photo at zoom 17 and outlines its marker (it is
never folded into a cluster). The photo page's location row has "Show on map" next to the
OpenStreetMap link. Without coordinates the page says so; without JavaScript it asks for
JavaScript. Controls and the popup follow the theme tokens; tiles are not filtered in dark mode.

## Later in this stage (2b)

Zoom (click / `z`, wheel, pinch, drag; loads the 4096 variant), swipe between photos on
touch, continuous grid scaling with Ctrl + wheel and pinch, end-to-end tests.
