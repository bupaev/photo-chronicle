# Architecture

Decisions agreed on 2026-11-16. Where this file and [requirements.md](requirements.md)
disagree, this file wins (requirements.md predates the move to static generation).

## Overview

```
Lightroom export (JPEG 4096 q90)            content root, outside the repo
        │
        ▼
pipeline/  (Node CLI, local)                scan → EXIF → variants → index
        │
        ▼
.chronicle/                                 gitignored build data
  ├── index.json                            photos, albums, stories; validated by Zod
  ├── cache.json                            per-photo source hash → skip unchanged
  └── media/<year>/<id>.w<width>.<hash8>.<ext>
        │
        ▼
Astro (static)  ──►  dist/ (HTML, CSS, JS only)
        │
        ▼
Hostinger shared hosting, photo.paulbu.com  dist/ and media/ are synced separately
```

- **No server-side code, no database.** Source of truth: EXIF/XMP in the photos and
  Obsidian-compatible markdown files.
- **Static generation** with Astro. Interactive parts (timeline controls, photo viewer,
  search, map) are small script modules (see below), not React islands.
- **Media never passes through the Astro build.** It is produced once by the pipeline and
  synced to the server incrementally, so a site rebuild stays fast at 10,000 photos.
- **Must work from Russia without a VPN** → no Cloudflare; everything is served from the
  Hostinger account (server in NL, no CDN).

## Hosting limits (Hostinger plan)

50 GB disk, **200,000 inodes**, 100 GB bandwidth/month, FTP. The inode limit is the binding
one: keep the file count per photo low (currently 6 media files + 1 HTML page) and avoid
per-photo directories under `media/`.

## Content model

- **Content root** — a folder outside the repo (`CHRONICLE_CONTENT_DIR`).
- **Folder** — a sub-folder named `YYYYMMDD - Title` (or `YYYY-MM-DD Title`). Its photos
  always appear in the timeline. A folder is *public* only if it contains a markdown file
  (any name ending in `.md`; with several, the alphabetically first is used and a warning is
  reported). Without markdown the folder is just a place to keep photos: no page, and the
  photo page shows no album row.
- **Album / story** — the markdown file of a folder. `type: event | place` (default `event`)
  makes an album (`/album/<id>/`, listed on `/albums/`); `type: story` makes a story
  (`/story/<id>/`, listed on `/stories/`, not among the albums). Id:
  `<slugified-title>-<yyyy-mm-dd>` from the *front matter* title and date (the folder date if
  the file has none), e.g. `rain-in-lisbon-2026-09-10`. Non-Latin titles are transliterated.
  Albums and stories share one id space; a duplicate is a hard error, as is a markdown file
  without usable front matter.
- **Photo** — a `.jpg` in a folder (or directly in the root).
  Photo id: lowercased file name without extension, e.g. `20260910-dsc00012`.
  Ids must be globally unique; duplicates are a hard error. `albumId` / `storyId` point to
  the public album or story of the photo's folder (never both); both are empty for loose
  photos and folders without markdown.

### Markdown format

YAML front matter (validated with Zod; unknown keys are ignored with a warning) followed by
a body:

| Key | Meaning |
|---|---|
| `title` | required |
| `subtitle` | optional |
| `date` | ISO date; defaults to the folder date |
| `place` | optional text |
| `main-photos` | file name (with or without extension) or a list; the first one that exists is the cover, default the first photo |
| `type` | `event` (default), `place`, `story` |
| `coordinates` | `lat,lon`; invalid values are ignored with a warning |

- **Albums:** the body is the description, rendered to HTML by the pipeline (paragraphs with
  bold, italic, strikethrough, links, inline code).
- **Stories:** the body is ordinary markdown (headings are shifted one level down because the
  page owns the `h1`; lists, quotes, links) mixed with Obsidian layouts:
  - A *layout line* contains only `![[photo.jpg]]`, `![[photo.jpg | 30%]]` and at most one
    `[[]]` text slot, separated by spaces. Consecutive layout lines are the rows of one layout.
  - Cells without a width share what the explicit widths leave, equally (`30%` + slot gives the
    slot 70%); rows that overflow are scaled to 100%; explicit widths below 100% stay (the row
    is centred). The index stores the resolved percentage of every cell.
  - The text of a layout is the blockquote (`>`) right after it; if the layout has a `[[]]`
    slot, blank lines may come in between. A slot on its own line puts the text below the
    photos. A blockquote after a layout without a slot is placed below the photos.
  - A photo name is matched against the files of the story's own folder (any case, with or
    without extension). Unknown names are dropped with a warning; so are a slot without a
    blockquote and a second slot.
- Rendering uses `markdown-it` with `html: false` (raw HTML is escaped, never passed
  through), unsafe link schemes refused and remote images disabled; the site inserts the
  pipeline's HTML as is.

### EXIF/XMP mapping

| Index field | Source tags, in priority order |
|---|---|
| `title` | XMP-dc:Title, IPTC:ObjectName |
| `description` | XMP-dc:Description, IPTC:Caption-Abstract, EXIF:ImageDescription |
| `alt` | XMP-iptcCore:AltTextAccessibility |
| `tags` | XMP-dc:Subject, IPTC:Keywords |
| `takenAt`, `utcOffset` | DateTimeOriginal + OffsetTimeOriginal, then CreateDate, then the date in the file name (with a warning) |
| `camera`, `lens` | Make, Model, LensModel |
| `exposure` | FocalLength, FocalLengthIn35mmFormat, FNumber, ExposureTime, ISO |
| `gps` | GPSLatitude, GPSLongitude (signed decimals) |
| `location` | Sublocation (XMP-iptcCore:Location), City, State, Country, with the IPTC equivalents as fallbacks |

`takenAt` is stored as local wall-clock time (`2026-09-10T14:31:53`) and the timeline sorts
by it, newest first; `utcOffset` is kept separately.

## Media variants

Generated per photo from the source JPEG. Sizes are the long edge; variants larger than the
source are skipped (never upscale).

| Purpose | Format | Long edge | Loaded |
|---|---|---|---|
| Timeline thumbnail | AVIF | 400, 800 | In the feed, via `srcset` |
| Single photo view | AVIF | 1600, 2560 | On the photo page, via `srcset` |
| Zoom | AVIF | 4096 | Only when the visitor zooms in |
| Fallback / social image | JPEG | 2048 | `<img>` fallback, `og:image` |
| Placeholder | ThumbHash (≈25 bytes, in the index) | — | Inline, before the image loads |

File name: `media/<year>/<photoId>.w<longEdge>.<hash8>.<ext>` (`w` is the long edge, so a
portrait `w400` file is 267×400), where `hash8` is derived from the source file content and
the pipeline's encoding settings. Files are therefore immutable and served with a one-year
cache lifetime. Changing any encoding setting renames every media file, so the upload step
must also delete files that are no longer referenced.

Measured on the 108-photo test set (2026-11-16, AVIF quality 50 for thumbnails and 55 for the
rest, JPEG quality 80): average 13 KB / 36 KB / 106 KB / 230 KB / 550 KB for AVIF
400 / 800 / 1600 / 2560 / 4096 and 302 KB for the JPEG — about 1.2 MB and 6 files per photo.

## Pipeline

- Lives in `pipeline/`, TypeScript, run locally with Node.
- Incremental: a photo is reprocessed only if its source hash or the encoding settings
  changed. Variants no longer referenced by the index are deleted.
- Metadata is read with ExifTool (`exiftool-vendored`); images are encoded with `sharp`.
- Output is validated against the Zod schema that the site also imports
  (`src/lib/schema.ts`), so the pipeline and the site cannot drift apart.
- If any photo fails, `index.json` is not rewritten and nothing is deleted; the previous
  index stays valid.
- `index.json` (version 2) holds every field of every photo (about 2 KB per photo) plus the
  collections. The site must not ship it to the browser whole: the timeline gets a compact
  per-year projection instead.
  - `albums[]`: `id`, `dirName`, `title`, `subtitle?`, `date`, `place?`, `coordinates?`,
    `photoIds` (ascending by time), `coverId`, `type` (`event` | `place`), `descriptionHtml?`.
  - `stories[]`: the same header fields (no `type`, no description) plus `blocks[]`, a
    discriminated union: `{kind:"prose", html}` or `{kind:"layout", rows:[{cells:[...]}]}`
    where a cell is `{kind:"photo", photoId, widthPercent}` or `{kind:"text", html, widthPercent}`.
  - Folder membership and markdown never touch the media: the cache only remembers photos, so
    editing markdown re-renders collections without re-encoding any image.
- Test metadata for the development photo set is recorded in
  `pipeline/fixtures/test-metadata.json` and applied with `pnpm pipeline:test-metadata`.
  Its album and story markdown is in `pipeline/fixtures/test-content/` (copied by hand into
  the content root).

## Site

- Astro, static output, `site: https://photo.paulbu.com`.
- Styling: SCSS Modules and design tokens shared with paulbu.com
  (`src/styles/`, fonts Dosis + Nunito self-hosted). Note: the Dosis subset has no Cyrillic,
  so Cyrillic headings fall back to Nunito.
- **No UI framework.** Pages are static HTML; behaviour comes from small processed
  `<script>` modules. Layout state lives in data attributes on `<html>` (see
  [ui-spec.md](ui-spec.md)), so first paint never waits for JavaScript.
- **Interactive widgets with real behaviour** (segmented control, bottom sheet, later the
  command palette, menus, tooltips) use `@ui-sdk/web` — Web Components from ui-sdk.dev,
  light DOM, headless, styled through `data-*` state attributes. It is a days-old beta:
  the version is pinned exactly (`0.1.0-beta.5`), components are imported per entry
  (`@ui-sdk/web/<name>`), and heavy ones (drawer, dialog, command) are loaded on first use.
  Simple toggles are native buttons with `aria-pressed`. React is not installed.
- The site reads `.chronicle/index.json` through Astro content collections (`file()` loader,
  which also reloads in dev when the pipeline rewrites the file).
- In development the media folder is served at `/media` by a local integration
  (`astro:server:setup`). `astro preview` cannot be extended, so `pnpm preview:local` builds
  and symlinks `dist/media` to the media folder for local production checks.
- Navigation between pages is ordinary full page loads with native cross-document view
  transitions (`@view-transition { navigation: auto }`) as progressive enhancement; Astro's
  `<ClientRouter />` is not used.
- URL scheme: `/` timeline, `/photo/<id>/`, `/albums/`, `/stories/`, `/album/<id>/`,
  `/story/<id>/`, `/search/` (state in the query: `?q=<text>&tags=a,b&year=2026&month=9&country=…&city=…&camera=…&lens=…`), `/map/`
  (`?photo=<id>` centres on a photo). The photo page also takes `?in=album:<id>`, `?in=story:<id>`
  or `?in=search:<encoded search query string>`: where it was opened from. The canonical URL is
  parameter-free; the parameter only changes what previous, next, the filmstrip and Back mean,
  applied in the browser (`src/lib/photo/context.ts`, `src/scripts/photo/context.ts`).
- Data endpoints (static JSON, compact tuples, fetched by the page scripts):
  `/data/timeline/<year>.json`, `/data/search.json` (every photo: the timeline tuple plus
  normalised searchable text, tags, title, country, city, camera and lens; filtering happens
  in the browser, fine up to about 10,000 photos; shared by the results page and the palette),
  `/data/palette.json` (albums and stories as `[id, title, photoCount]`),
  `/data/map.json` (photos with GPS: the timeline tuple plus lat, lon),
  `/data/context/album/<id>.json` and `/data/context/story/<id>.json` (`{title, photos}`: the
  photos in the order the photo page steps through them, as timeline tuples, which is enough for
  filmstrip thumbnails and image warming; album order is oldest first as on the album page,
  story order is the order of appearance in the story, each photo once; a search context reuses
  `/data/search.json` and the same matching function as the results page).
- **Command palette** (`src/components/command-palette`, in the base layout, so on every
  page including the photo page): a `ui-dialog` around a `ui-command`. Only a tiny trigger
  (the overlay host, below) is in the initial load; the dialog, command and `src/scripts/overlays/palette.ts` are imported on first use
  and the two data files are fetched on first open. What the list contains is decided by
  pure functions in `src/lib/palette/` (facets, ranking, groups, recents); the results page
  (`src/scripts/search.ts`) shows the current search as chips and the palette only ever
  navigates to `/search/?…`.
- **Settings panel** (`src/components/settings`, in the base layout): one content component in two
  containers, a `ui-dialog` (from 769 px) and a `ui-drawer` (below), loaded on first use by
  `src/scripts/overlays/settings.ts`; only the overlay host is in the initial load. Controls are bound by
  `src/scripts/preferences/controls.ts` through one attribute, `data-preference="<name>"`; the segmented controls are upgraded only when the panel opens, so
  the chosen value is also written to their `default-value`.
- **Overlays** (`src/scripts/overlays/`): the command palette, the settings panel and the
  shortcuts dialog share one host. `registry.ts` lists them as `{ id, load() }`; each overlay
  module exports `open(options?)` and `close()` and is imported on first use (a failed import is
  retried). `host.ts` owns which overlay is open, as `data-overlay="palette" | "settings" |
  "shortcuts"` on `<html>`, with `openOverlay`, `closeOverlay`, `toggleOverlay`, `activeOverlay`
  and `replaceOverlay`. The policy is the same for all: one at a time; opening while another is
  open is ignored, except as a replacement (settings to shortcuts, a palette row to settings or
  shortcuts). Anything that asks "is a modal open?" (photo keys, zoom, grid gestures, the rail)
  calls `activeOverlay()`. Triggers are markup: `data-overlay-trigger="<id>"` (the host adds
  `aria-haspopup` and `aria-keyshortcuts`, derived from the shortcut registry; a trigger inside an
  open overlay replaces it). `bindDialog` shares the `openchange` bookkeeping of the `ui-dialog` /
  `ui-drawer` containers, `components/dialog-shell` is the markup of the shortcuts and settings
  dialogs and `styles/overlay.scss` the chrome (backdrop, panel, dark tint, motion) that the
  palette uses too. A new overlay is one registry entry, one module with `open` and `close`,
  markup built on the shell and, if it has a key, `toggles` in the shortcut registry.
- **Hotkeys** (`src/scripts/hotkeys.ts`): one `keydown` listener on `document`. Page code
  registers what a shortcut does with `onShortcut(id, handler, { when })`, where `id` is an entry
  of `src/lib/shortcuts/registry.ts`; no key literals live in handlers. The registry also says
  who acts on a shortcut (`handled`: the dispatcher, a widget such as the palette's list or
  Leaflet, or a pointer gesture), which page kinds it applies to (`appliesTo`), which overlay it
  belongs to (`scope`) or toggles (`toggles`: the overlay host registers those itself). Matching
  and the policy (not while composing, not when already handled, not in a text field, exact
  modifiers, only what belongs to the open overlay) are pure functions in
  `src/lib/shortcuts/match.ts` with unit tests; `tests/hotkeys-drift.test.ts` fails when the
  registry and the registrations drift apart.
- **Preferences** (`src/scripts/preferences/`): `store.ts` is the typed store (`getPreference(name)`,
  `setPreference(name, value)`, `subscribe`, cross-tab follow); value types, validation and
  defaults come from `preferenceDefinitions` in `src/lib/preferences-config.ts` (the boot script is
  generated from it), and the page and storage are injected so it is unit-tested with a fake
  storage. `theme.ts` resolves System / Light / Dark (cookie, live system changes), `controls.ts`
  binds every control that carries `data-preference="<name>"` (a segmented control, range, checkbox
  or button, by what it is), `index.ts` is the browser wiring with `initPreferences()` called from
  the shell entry (`src/scripts/app.ts`). Consumers subscribe: `grid-sizes.ts` recomputes image
  `sizes` on grid pages, `photo/sizes.ts` on the photo page, the rail reacts to its own value.
  The palette builds its setting rows from the definitions and the dictionary
  (`palette.settings.preferences`) with one command, `{ type: "preference", name, value }`. A new
  preference is one entry in the config, one dictionary label and one control in the markup.
- **Navigation rail** (`src/components/navigation-rail`): `data-rail` (`pc:rail`) switches it between
  the full and the compact 56 px column through `--rail-width`; `src/scripts/rail.ts` (initial
  load) owns the chevron, the `[` key and the tooltips, importing `@ui-sdk/web/tooltip` when idle.
- **Photo page behaviour** is split into small modules under `src/scripts/photo/` (`back`,
  `copy-link`, `keys`, `context`, `sizes`, zoom controller, gestures: pan, pinch, tap, swipe, image
  warming) wired by the small entry `src/scripts/photo/index.ts`; `zoom.ts` is the only writer of
  `data-zoomed`, `is-easing`, `is-dragging` and `data-zoomable`; the maths and rules are pure
  functions in `src/lib/photo/` (`context`, `zoom`, `swipe`, `trail`, `strip`) with unit tests.
  The thumbnail morph is one inline script (`src/lib/view-transition-script.ts`); the grid scale
  gestures are `src/scripts/grid-gestures.ts` with `src/lib/grid/scale-gesture.ts`.
- **Theme** has three settings (`src/lib/theme.ts`): System (no cookie, follows
  `prefers-color-scheme` live), Light and Dark (the `color-scheme` cookie shared with paulbu.com).
  The boot script sets `data-color-scheme` (the look) and `data-theme-setting` before first paint.
- **End-to-end tests:** Playwright Test in `e2e/`, `pnpm test:e2e`. The config starts
  `pnpm preview:local` on port 4400 as its web server and runs a desktop Chromium project and a
  375 px touch project; unit tests stay in Vitest.
- **Map: Leaflet 1.9.4** (npm, bundled locally, imported only by the map page's script;
  the 2.0 line is still alpha/beta). Tiles are the standard OpenStreetMap raster tiles
  (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, URL and attribution in
  `src/lib/map/config.ts`). They are requested by the visitor's browser from openstreetmap.org,
  which makes them the **only third-party request on the site**. That is acceptable because
  it happens only on `/map/`, carries no cookies or scripts, the site works without it
  (photos, albums and search never depend on it), and openstreetmap.org is reachable from
  Russia. If OSM's tile usage policy becomes a problem, swap the URL for a paid or
  self-hosted tile source. Clustering is our own grid clustering with a merge of clusters closer than 16 px (`src/lib/map/cluster.ts`).
- **Localization (planned, not implemented):** the default locale has no URL prefix; other
  locales live under `/<lang>/…`. Album/story front matter will carry per-locale variants of
  text fields. Do not hard-code UI strings in components — keep them in one dictionary file.

## Design direction

- Visual style: Figma "Design" page (pinstripes, gold accent, Nunito) — echoes paulbu.com.
- Structure: wireframes + "Main ideas" notes — left navigation rail on desktop (consonant
  with paulbu.com/cv/), bottom bar on mobile, no top menu bar, limited grid width.
- Minimalism modelled on Samsung Gallery and photos.sambecker.com: almost no chrome, the info
  panel is typography rather than cards, search is a command palette.
- The paulbu.com brand lives in the navigation rail and story headings; photo surfaces stay
  neutral.

## Delivery stages

1. **Pipeline** — scan, EXIF, variants, index. *(current)*
2. Timeline and single photo page with info panel.
3. Albums (markdown). *(basic version done)*
4. Stories (Obsidian layout syntax). *(basic version done)*
5. Map and search *(basic versions done)*. Later: video, panoramas, PWA, localization.

ui-sdk.dev is used as an experiment. If the beta proves unstable, the fallback is native
`<dialog>` / `popover` and hand-written behaviour; Base UI is React-only and would force
React islands.
