# Architecture

The system document: what Photo Chronicle is, the constraints it lives under, how the code is
organised, how the runtime and the pipeline work, and why. Task-oriented instructions are in
[development.md](development.md); the UI contract is [ui-spec.md](ui-spec.md); how photos are
exported and named is [photo-export.md](photo-export.md); [requirements.md](requirements.md) is the
original product brief (this file wins where they disagree).

## 1. Purpose and constraints

A personal photo gallery for photos.paulbu.com: a timeline of every photo, albums, stories (long
reads with photos laid out in the text), a map and search. Roughly 10,000 photos, a handful of
visitors a day, one author.

- **Static, no server, no database.** The site is HTML, CSS and JS on shared hosting. The source of
  truth is the EXIF/XMP written by Lightroom and Obsidian-style markdown files.
- **Must work from Russia without a VPN** → no Cloudflare, no third-party CDN; everything is served
  from one Hostinger account (server in NL). The only third-party request is the OpenStreetMap
  tiles on the map page (the page works without them).
- **Hostinger limits:** 50 GB disk, **200,000 inodes** (the binding limit), 100 GB bandwidth per
  month, FTP. So the file count per photo stays low (6 media files, plus the photo page: a directory
  and its `index.html`, about 8 inodes per photo in all) and there are no per-photo directories
  under `media/`. [publishing.md](publishing.md) has the arithmetic.
- **Media never passes through the Astro build.** The pipeline produces it once, outside the build;
  the site only links to it. A rebuild stays fast at 10,000 photos and the media is synced to the
  server separately and incrementally.
- **Reading works without JavaScript, as far as static HTML goes.** Without scripts the visitor
  has: the timeline's newest 60 photos (the rest of the timeline is fetched by script), the album
  and story lists, album and story pages, and photo pages with their previous and next links
  (the timeline neighbours) and Back. Without scripts they do not have: the rest of the timeline,
  search and the map (their pages say they need JavaScript), the palette, settings and shortcuts
  (their buttons are hidden), context navigation (`?in=`), zoom, swipe and copy link. The inline
  boot script is JavaScript too: without it the page shows the default look.

## 2. Data flow

```
Lightroom export (JPEG 4096, q90)            content root, outside the repo
  album folders + markdown                   (CHRONICLE_CONTENT_DIR)
        │
        ▼
pipeline/  (Node CLI, local)                 scan → markdown → EXIF → variants → cache → index → prune
        │
        ▼
.chronicle/  (CHRONICLE_OUT_DIR, gitignored)
  ├── index.json                             photos, albums, stories; validated by Zod
  ├── cache.json                             per photo: hashes, size, mtime, finished Photo record, people facts
  ├── media/<year>/<id>.w<edge>.<hash8>.<ext>             public photos (and <id>.full.<hash8>.jpg, the download)
  ├── media/u/<slug>/<year>/…                              unlisted photos (served under /u/<slug>/)
  └── media-private/<year>/…                               private photos, never uploaded
        │
        ▼
Astro build (src/content.config.ts)  ──►  dist/   HTML, CSS, JS, JSON endpoints (no media)
        │
        ▼
Hostinger, photos.paulbu.com                  dist/ and media/ are synced separately
```

`src/lib/schema.ts` (the Zod schema of `index.json`), `src/lib/media-spec.ts` (variant sizes
and file naming) and `src/lib/slug.ts` (names in URLs) are the only files the pipeline and the site share; that is what keeps them
from drifting.

## 3. Layer model and import boundaries

| Layer | Directories | May import |
|---|---|---|
| Pure logic | `src/lib/**` except `build/` | other pure logic, `src/i18n`, `zod`; no browser or Node globals, no Astro modules, no Node built-ins, nothing from `build/`, `scripts`, `components`, `pages`, `layouts` |
| Build-only | `src/lib/build/` | Node, `astro:content`, pure logic; not components, pages, layouts, scripts |
| Browser | `src/scripts/**` | pure logic, `src/i18n`, Leaflet; not `lib/build`, Node, components, pages, the pipeline |
| Astro | `src/pages`, `src/layouts`, `src/components` | everything under `src/lib` (incl. `build`), `src/i18n`, `src/styles` |
| Pipeline | `pipeline/**` | Node, sharp, ExifTool; from the site only `src/lib/schema.ts`, `src/lib/media-spec.ts` and `src/lib/slug.ts` |
| Tooling | `integrations/`, `scripts/` (the repository root, not `src/scripts/`), `e2e/`, `tests/` | anything (they run in Node) |

What `pnpm lint` enforces (`eslint.config.mjs`): the import boundaries of the table (static imports
through `no-restricted-imports`, dynamic `import("...")` with a literal specifier through a small
local rule), including **pure → build** (nothing under `src/lib` outside `build/` and tests may
import `src/lib/build`); and `no-restricted-globals` for `window`, `document`, `navigator`,
`localStorage`, `sessionStorage`, `location`, `history`, `Buffer` and `process` in `src/lib`. The
exceptions are three files, listed in the config with their reason: the two inline-script
generators (`boot-script.ts`, `view-transition-script.ts`, where those names are text) and
`shortcuts/platform.ts` (reads `navigator`). A dynamic import whose specifier is not a literal
cannot be checked.

`src/lib` modules are written so the same code renders markup on the server at build time and in
the browser at run time (the grid items, the palette list, the shortcuts list), which is why they
must not touch the DOM. A wire format is split by environment: the format, the encoder of an
environment-independent value (`encodeTuple`) and the decoder the browser runs stay in the pure
module; whatever needs a `Photo`, ThumbHash or `Buffer` to produce a record (`photoToItem`,
`toSearchRecord`, `toMapRecord`) is in `src/lib/build/`. Browser bundles therefore contain no
build-only code.

### How strongly each rule is held

The documents use "single source of truth" and "enforced"; this is what that means in practice.

- **Enforced by `pnpm lint`:** the import boundaries above, the browser/Node globals rule, no
  enums, floating promises, and that every e2e spec takes `test` from the hermetic fixture.
- **Generated from one place:** the boot script is generated from `preferences-config.ts`
  (`lib/boot-script.ts`); the palette's preference rows, the settings snapshot, the store's types and
  the shortcuts dialog and `aria-keyshortcuts` derive from their configs; the grid item markup is one
  function used by the build and by the browser; the variant sizes and file names are one module
  imported by the pipeline and the site.
- **Mirrored by hand and checked by a drift test:** the layout numbers in `lib/layout.ts` and in
  SCSS (`tests/layout-constants.test.ts` compares the declared constants; it does not measure a
  layout), the shortcut registry and the `onShortcut("<id>")` calls (`tests/hotkeys-drift.test.ts`
  scans the source for the literal ids, it does not run the handlers), page kinds, the e2e fixture
  description against the pipeline's naming. A drift test says two copies agree today, nothing more.
- **Documented interfaces, neither generated nor checked:** the names that markup, CSS, scripts and
  specs share. The timeline markup (`.tl-root`, `.tl-month`, `.tl-heading`, `.tl-grid`, `.tl-item`),
  `figure.photo` and `img[data-photo-image]`, `data-photo-id`, `data-photo-sizes` and
  `data-photo-controls`, `data-preference="<name>"`, the overlay ids and their markup hooks
  (`data-overlay`, `data-overlay-trigger`, `dialog[data-dialog="<id>"]`,
  `data-dialog-close`, `data-dialog-focus`). Renaming one means searching the
  repository; the e2e specs cover the main paths, not every use.
- **Convention only:** the rest of CLAUDE.md (guard clauses, named exports, kebab-case files,
  validate at boundaries).

## 4. Module map

### `src/lib` (pure logic)

| Path | Responsibility |
|---|---|
| `schema.ts` | Zod schema of `index.json` and the `Photo`, `Album`, `Story` types. Shared with the pipeline |
| `media-spec.ts` | Variant sizes, their roles, `variantPath`, scaling. Shared with the pipeline |
| `slug.ts` | A name as an ASCII URL segment (transliterated). Shared with the pipeline |
| `audience.ts` | **The audience filter**: `publicView`, `shareView` and `unlistedSections` (see [access-control.md](access-control.md)). The only thing that decides what is visible |
| `shares.ts` | The share-link records and `shares.json` (strict format, canonical id, expiry rules); shared with the CLI and, as a mirror, the PHP gate |
| `media.ts` | Turns variant paths into URLs (`PUBLIC_MEDIA_BASE`), thumbnail URLs and sizes |
| `storage-keys.ts`, `data-paths.ts` | The storage keys that are not preferences; the URLs of the JSON files under `/data/` (`tests/data-paths.test.ts` compares them with the pages) |
| `preferences-config.ts` | **Single source of truth** for the view preferences (attribute, storage key, values, fallback) |
| `boot-script.ts` | Source of the inline head script that restores preferences and theme before first paint (generated from the config) |
| `view-transition-script.ts` | Source of the inline script that names the one element that morphs between thumbnail and photo |
| `layout.ts` | Layout constants TypeScript needs; mirrored in SCSS and guarded by `tests/layout-constants.test.ts` |
| `theme.ts` | Pure theme logic: setting, look, cookie string |
| `nav.ts`, `icons.ts`, `html.ts`, `text.ts`, `dates.ts` | Navigation sections, the icon set, HTML escaping, text helpers, date formatting |
| `grid/` | The photo grid: `GridItem`, the compact tuple wire format, item and grid markup, `sizes`, gap rules, the scale gesture state machine |
| `timeline/` | Month grouping, the per-year manifest, month markup, locating a photo across lazily loaded years |
| `collection/` | Album and story headings, hrefs, membership, story photo order, card `sizes`; the tags made from the visible photos, with their covers (`tags.ts`) |
| `download/` | Downloads: what a record offers (`source.ts`: a photo's `download`, a video's first MP4), the per-collection list and the archive's entry names (`file.ts`), `formatBytes`, CRC-32 (`crc32.ts`), the STORE-only streaming ZIP writer with ZIP64 (`zip.ts`) and `writeArchive` (`archive.ts`: at most three fetches in flight, order kept, abortable; `fetch` and the sink are injected) |
| `photo/` | Photo page logic: context (`?in=`), neighbours, filmstrip, `srcset`, `sizes`, zoom maths, swipe rules, the Back trail, info formatting |
| `search/` | Query in the URL, normalisation, matching, records (`/data/search.json`), chips, result paging |
| `palette/` | What the command palette lists: groups, facets, ranking, recents, markup |
| `shortcuts/` | The shortcut **registry**, key matching and the one firing policy, markup of the shortcuts dialog |
| `map/` | Marker clustering, map records, tile configuration |

### `src/lib/build` (Node, build time)

| Path | Responsibility |
|---|---|
| `chronicle-paths.ts` | Where `index.json` and `media/` are (`CHRONICLE_OUT_DIR`, `.env`) |
| `index-loader.ts` | Astro content loader that reads `index.json` as one entry; a bad file fails the build; reloads in dev |
| `chronicle.ts` | `getPhotos`, `getAlbums`, `getStories`, `getUnlistedSections` over the content collection, **after the audience filter**; the only reader of the index |
| `audience.ts` | Which audience this run builds for (`CHRONICLE_AUDIENCE`; `full` only in `astro dev` and in `pnpm build:full`, which may not write into `dist/`; `share` only in `pnpm share` builds, into `dist-shares/<id>/site`) |
| `share.ts` | The share a `share` build is made for: the record read from the store by `CHRONICLE_SHARE_ID` (unknown or expired fails the build), and the "Shared with you until" notice |
| `placeholder.ts`, `thumbhash-color.ts` | ThumbHash to a data URL and to an average colour (`thumbhash-color` uses `Buffer`) |
| `photo-item.ts` | The photo to `GridItem` projection (decodes a ThumbHash), memoised per photo object; `photoAlt` |
| `search-record.ts`, `map-record.ts` | A `Photo` to its row of `/data/search.json` / `/data/map.json`. Only the encoding side lives here; the formats and the browser decoders are in `lib/search/records.ts` and `lib/map/records.ts` |
| `cover.ts`, `cards.ts` | Card and cover images and the album/story cards (built from `Photo` objects, used by Astro pages only) |

### `src/scripts` (browser)

| Path | Responsibility |
|---|---|
| `app.ts` | The shell entry, loaded on every page: preferences, hotkeys, overlays, sign-out |
| `page-kind.ts` | Reads the page kind the layout declared (`data-page` on `<html>`) |
| `hotkeys.ts` | The one global `keydown` dispatcher; `onShortcut(id, handler)`. Widget-local handlers exist beside it (the palette's list in `overlays/combobox.ts`, the keys of Leaflet) |
| `overlays/` | The overlay host (`host.ts`, `registry.ts`, `init.ts`, `bind-dialog.ts`) the three overlays (`palette`, `settings`, `shortcuts`) and the palette's field with a list (`combobox.ts`) |
| `preferences/` | The typed preference store, theme, control binding, browser wiring |
| `rail.ts` | Navigation rail collapse, `[` key, quick controls (started by `app-layout.astro`, which has the rail) |
| `rail-tips.ts` | The rail's tooltips: one shared popover |
| `grid.ts` | `setUpGrid()`: starts the grid modules below; called by the pages with a grid (timeline, album, search), loaded by no other |
| `grid-gestures.ts` | Grid scale by Ctrl+wheel and keys 1/2/3; starts the pinch |
| `grid-pinch.ts` | Grid scale by a two-finger pinch: the grid follows the fingers |
| `grid-anchor.ts` | Keeps the photo under the pointer in place while the grid changes its size |
| `grid-scrub.ts` | Hover scrubbing of video tiles |
| `grid-settings.ts`, `grid-sizes.ts` | Grid `sizes` follow the preferences |
| `timeline-loader.ts` | Progressive loading by year, the `?at=` deep link |
| `search.ts` | The results page |
| `map.ts` | The map page (Leaflet) |
| `photo/` | The photo page: `index.ts` wires `zoom`, `gestures`, `keys`, `context`, `back`, `sizes`, `warm`, `info`, `info-transition`; `step` goes to another photo without a navigation |
| `download-all.ts` | "Download all" of the album and story pages: list, question above 500 MB, picker or Blob, progress, Cancel (`[data-download-all]`; markup in `components/download/`) |
| `copy-link.ts` | The copy-link buttons of the photo, album and story pages (`[data-copy-link]` in a `[data-copy]` group with its live region) |
| `fetch-json.ts` | Fetch and decode a JSON file |

### `src/components`, `src/layouts`, `src/pages`, `src/styles`, `src/i18n`

| Path | Responsibility |
|---|---|
| `layouts/base-layout.astro` | `<html>`, head, boot scripts, the three overlay containers, the shell script. Takes the `page` kind |
| `layouts/app-layout.astro` | Base layout plus the navigation rail, bottom bar and `<main>` |
| `components/navigation-rail`, `bottom-bar` | Desktop/tablet rail and phone bottom bar |
| `components/command-palette`, `settings`, `shortcuts-dialog`, `dialog-shell` | Overlay markup (shell shared by dialogs) |
| `components/photo` | Photo page parts: image, toolbar, filmstrip, info panel |
| `components/collection`, `story` | Album/story cards, story body |
| `components/copy-link` | The copy-link button of the album and story headings |
| `components/icon` | Renders an icon from `lib/icons.ts` |
| `pages/` | Routes (see section 5.7); `pages/data/*.json.ts` are the JSON endpoints |
| `styles/` | Global SCSS: tokens, mixins, typography, the grid (`timeline.scss`), overlay chrome, map |
| `i18n/en.ts`, `i18n/en/`, `format.ts` | The one UI dictionary, a file per section gathered by `en.ts`, so that a page loads only the sections its scripts name (every string the site writes itself; Leaflet's own zoom control and attribution are third-party text) and placeholder filling |

### `pipeline` (Node, local)

| Path | Responsibility |
|---|---|
| `cli.ts`, `config.ts`, `summary.ts` | Entry point, `.env`/flags, the end-of-run summary |
| `pipeline.ts` | `runPipeline`: orchestration only (section 6) |
| `photo-step.ts` | `processPhoto`: reuse, refresh or encode one photo; `assemblePhoto` |
| `cache.ts` | Cache schema, the reuse decision, the hash fast path |
| `scan.ts`, `folder-name.ts`, `ids.ts` | Content root scan (photos, videos, Live Photo companions), folder name parsing, ids and slugs |
| `video-step.ts` | `processVideo`: reuse, metadata refresh, repair or encode one video; its record and cache entry |
| `video-probe.ts`, `video-plan.ts` | ffprobe facts (displayed size, rate, VFR, audio, HDR); the pure recipe: size fit, frame rate, ffmpeg arguments, poster and sprite times, the encoding identity and `hash8` |
| `video-tools.ts`, `video-validate.ts`, `video-frames.ts` | ffmpeg capability check and runs; the checks before a rendition is renamed into place; poster frame and sprite from the rendition |
| `video-metadata.ts`, `video-taken-at.ts`, `lightroom-catalog.ts` | A video's metadata from the Lightroom catalogue and the file, the privacy union and `needs-review`; the capture time rules; the read-only catalogue reader |
| `markdown/`, `collections.ts` | Front matter, story layout syntax, rendering; albums, stories and the index |
| `photo-metadata.ts`, `exif-reader.ts` | EXIF/XMP to index fields, people and the `private` keyword; the ExifTool wrapper |
| `people.ts`, `visibility.ts`, `audit.ts` | The people registry, the visibility rules and the unlisted slug, warnings about what the filter leaves out |
| `photo-encode.ts`, `photo-variants.ts` | sharp encoding, ThumbHash; encoding settings, variant planning and the download's `hash8` |
| `exif-segment.ts` | The EXIF block of a photo's download, written by hand (date and credit only) |
| `hash.ts`, `fs-utils.ts`, `pool.ts` | Source hashing, atomic writes and pruning, bounded concurrency |
| `fixtures/` | The owner's local test content; only `apply-test-metadata.test.ts` uses its script (see development.md) |

### Tooling and tests

| Path | Responsibility |
|---|---|
| `integrations/chronicle-media.ts` | Astro integration: serves `.chronicle/media` at `/media` in dev; links it into `dist/` for `preview:local` |
| `scripts/check-leaks.ts`, `scripts/leaks.ts` | `pnpm check:leaks`: scans a build for anything private ([access-control.md](access-control.md#the-leak-check)) |
| `scripts/share.ts`, `scripts/build-shares.ts`, `scripts/gate-lib/shares-store.ts`, `share-args.ts`, `share-build.ts`, `share-report.ts` | `pnpm share` and `pnpm build:shares`: the share-link store, its CLI, the share builds and their `media.json` ([access-control.md](access-control.md#share-links-phase-3)) |
| `scripts/deploy.ts`, `scripts/deploy-lib/`, `scripts/publish-plan.ts`, `scripts/publish-lib/` | `pnpm run deploy` (alias `pnpm ship`): the pure step list and its path rules (`steps.ts`), lftp and its redaction (`lftp.ts`), the Keychain, delete-later, media moves and the build/env check; `pnpm publish:plan`: the plan and the per-target published state (`.chronicle-deploy/`) ([publishing.md](publishing.md)) |
| `scripts/users.ts`, `scripts/gate-config.ts`, `scripts/gate-dev.ts`, `scripts/secret-new.ts` | `pnpm users`, `pnpm gate:config`, `pnpm gate:dev`, `pnpm secret:new`: the gate's users and configuration, the local gate |
| `scripts/check-dead.ts` | `pnpm check:dead`: unused exports and dictionary keys (a shallow check; its limits are in its header and in development.md) |
| `.github/workflows/ci.yml` | The gate on a server: lint, tests, types, end-to-end (Chromium, touch), WebKit smoke. The repository has no remote yet |
| `tests/` | Source-scan and drift tests (section 8) |
| `e2e/` | Playwright specs, the synthetic content generator (`e2e/fixtures/`) and its preparation (`e2e/prepare.ts`) |

## 5. Runtime mechanisms

### 5.1 Boot script and state on `<html>`

State that changes layout lives in data attributes on `<html>`; CSS reads them. An inline head
script (`lib/boot-script.ts`, generated from `preferences-config.ts`) restores them from
`localStorage` and the theme cookie before first paint, so nothing flashes and nothing waits for
JavaScript.

| Attribute | Written by | Meaning |
|---|---|---|
| `data-grid-scale`, `data-grid-gap`, `data-date-grouping`, `data-info-panel`, `data-rail`, `data-lights` | boot script, preference store | The view preferences |
| `data-color-scheme`, `data-theme-setting` | boot script, theme | The resulting look (`light`/`dark`) and the setting (`system`/`light`/`dark`) |
| `data-page` | layout (from its `page` prop) | The page kind: `photo`, `grid`, `map`, `other` |
| `data-overlay` | overlay host | The open overlay, absent when none |
| `data-zoomed` | `src/scripts/photo/zoom.ts` | The photo is zoomed (the only writer) |
| `data-context-pending` | inline script on the photo page | Context (`?in=`) not yet known |

### 5.2 Preference store

`src/scripts/preferences/store.ts` is a typed store over the attributes: `getPreference(name)`,
`setPreference(name, value)`, `subscribePreference`, validation against `preferenceDefinitions`,
persistence to `localStorage` (which may be blocked), following changes from other tabs (`storage`
events) and re-reading everything when the page comes back from the back/forward cache (`resync`). The
page and the storage are injected, so it is unit-tested without a browser. `theme.ts` resolves
System / Light / Dark (cookie `color-scheme`, shared with paulbu.com; System is the absence of the
cookie and follows the device live). Controls bind through one attribute,
`data-preference="<name>"` (`preferences/controls.ts`); the palette builds its settings rows from
the same definitions. A preference is therefore one config entry, one dictionary label and one
control in the markup.

### 5.3 Overlay host

The palette, the settings panel and the shortcuts dialog share one host (`src/scripts/overlays/`).
`registry.ts` lists them as `{ id, load() }`; each module exports `prepare(options?)` (asynchronous, invisible), a synchronous
`show(options?)` and `close()`, and is imported on first use (a failed import is retried). The host
checks a generation counter after every await and calls `show` only for the open that is still
current, so closing or replacing an overlay while it prepares can never leave a visible dialog. `host.ts` owns which overlay is open
(`data-overlay` on `<html>`) with `openOverlay`, `closeOverlay`, `toggleOverlay`, `activeOverlay`,
`replaceOverlay`. One overlay at a time; opening while another is open is ignored except as an
explicit replacement. Anything that asks "is a modal open?" calls `activeOverlay()`. Triggers are
markup (`data-overlay-trigger="<id>"`); `init.ts` adds `aria-haspopup` and `aria-keyshortcuts`
(from the shortcut registry) and registers the toggle key of every overlay that declares one.
Each overlay is one native `<dialog data-dialog="<id>">` shown with `showModal()`: the browser gives the
focus trap, Escape, the inert page and the return of focus, and `bind-dialog.ts` adds the close button
(`data-dialog-close`), the first focus (`data-dialog-focus`, else the dialog itself), a press on the backdrop
and the news to the host. The scroll lock and the scrim are
page CSS (`html:has(dialog:modal)` and `body::after` in `styles/base.scss`): the scrim is not the
`::backdrop`, because that goes at once with the top layer where `overlay` cannot be animated. A closed
dialog stays laid out with `visibility: hidden`, so its motion is a plain transition
(`styles/overlay.scss`): WebKit does not run a transition of `display` when a dialog closes.

### 5.4 Hotkey dispatcher and registry

`src/lib/shortcuts/registry.ts` lists every shortcut: id, description key, key combinations, who acts
on it (`handled`: the dispatcher, a widget such as the palette list or Leaflet, or a pointer
gesture), the page kinds it applies to (`appliesTo`), the overlay it belongs to (`scope`) or
toggles (`toggles`). The shortcuts dialog, `aria-keyshortcuts` and key hints are all derived from
it. `src/scripts/hotkeys.ts` is the one global `keydown` dispatcher (a `document` listener); page
code registers behaviour with `onShortcut(id, handler, { when })`, never with key literals. Keys
that belong to a widget are handled by the widget (`handled: "widget"` in the registry): the
palette's field has its own listener (`overlays/combobox.ts`), and Leaflet handles its keys. `lib/shortcuts/match.ts` holds the
pure matching and the single firing policy: not while composing text, not when already handled, not
in a text field (unless the combination has a modifier), exact modifiers, only what belongs to the
open overlay. `tests/hotkeys-drift.test.ts` fails when the registry and the registrations disagree.

Shortcuts do not depend on the keyboard layout. A key is matched by `event.key` first. When that
fails and `event.key` is one character outside ASCII (a Russian, Ukrainian, Greek or Hebrew layout),
the matcher compares `event.code`, the physical key, with the US-layout position of the shortcut's
key (`physicalKey` in `registry.ts`: letters `KeyX`, digits `DigitN`, a small table for the
symbols; `?` is Shift+Slash). An ASCII `key` is never second-guessed, so on AZERTY or QWERTZ the
character the visitor sees decides (the physical Q key of AZERTY types "a" and does not fire the
shortcut bound to "q"). Modifiers stay exact, so Cmd/Ctrl+K works on a Russian layout too. Keys that
are not matched here are unaffected: the palette list and Leaflet use named keys (arrows, Home,
End, Enter) and `+`/`-`.

### 5.5 Page kinds

Each page declares its kind once, as the `page` prop of its layout; the layout writes
`data-page`; `src/scripts/page-kind.ts` reads it. Shortcuts use it (`appliesTo`, group order).
It does not load anything: a page's own script starts what the page needs (`setUpGrid()` on the grid
pages, kinds `grid` and `album`). `album` and `story` exist for the Esc that goes back to their list. `PAGE_KINDS` is in the
registry; `tests/page-kinds.test.ts` fails if a kind the registry uses is declared by no page.

### 5.6 Wire formats

- **Grid tuple** (`lib/grid/tuples.ts`): `[id, width, height, hash8, color, takenAt, alt, dir, duration]` (`dir` is
  the media folder prefix: `""`, `private/` or `u/<slug>/`; `duration` is 0 for a photo, else the
  seconds of a video rounded to the nearest, at least 1; the decoder also accepts the previous 8-field tuple); the
  compact form of a `GridItem` shipped in per-year files and as the head of other records.
  `decodeTuple` validates what the browser receives.
- **Search record** (`lib/search/records.ts`): the tuple, then `text` (normalised searchable text),
  `tags`, `title`, `country`, `city`, `camera`, `lens`.
- **Map record** (`lib/map/records.ts`): the tuple, then `lat`, `lon`.
- **Palette** (`/data/palette.json`): albums and stories as `[id, title, photoCount]`.
- **Context** (`/data/context/album/<id>.json`, `.../story/<id>.json`, `.../tag/<id>.json`): `{ title, photos }`, the
  photos as tuples in the order the photo page steps through them.

- **Downloads** (`/data/downloads/album/<id>.json`, `.../story/<id>.json`, `.../u/<slug>.json` for an unlisted
  section; `lib/download/file.ts`): `{ name, items }`, `name` the archive's folder (the id) and `items` the files
  "Download all" archives as `[id, path, bytes]` in the page's order (an album's `photoIds`, a story's text order,
  each once). `path` is the media path with its audience prefix (`private/…`, `u/<slug>/…`: `mediaUrl(path)` is the URL),
  `bytes` the size from the index; the ZIP's names are `NN-<id>.<jpg|mp4>` from it (`archiveEntries`). Fetched only on
  click, so the grid tuple stays as it is. It is made from the same `getAlbums()` / `getStories()` /
  `getPhotos()` / `getUnlistedSections()` as the page, so the audience filter has already run: the public
  build's files hold public items only, the full build's everything, a share build's the shared item's. The
  leak scan reads them like any other data file (a private id, hash or `private/` path fails it;
  `sectionOf` in `scripts/leaks.ts` lets `data/downloads/u/<slug>.json` name its own section's files).

Static JSON endpoints (`src/pages/data/`): `timeline/<year>.json`, `search.json`, `palette.json`,
`map.json`, `context/album/<id>.json`, `context/story/<id>.json`, `context/tag/<id>.json`, `downloads/album/<id>.json`,
`downloads/story/<id>.json`, `downloads/u/<slug>.json`. Search filtering happens in the
browser (fine to about 10,000 photos); the file is shared by the results page and the palette.

### 5.7 URLs and context navigation

`/` timeline (`?at=<photoId>` deep link), `/photo/<id>/`, `/albums/`, `/stories/`, `/album/<id>/`,
`/story/<id>/`, `/tags/`, `/tag/<id>/` (the slug of the tag; a second tag with the same slug gets `-2`), `/search/` (state in the query: `q`, `tags`, `year`, `month`, `country`, `city`,
`camera`, `lens`), `/map/` (`?photo=<id>` centres on a photo).

The photo page also takes `?in=album:<id>`, `?in=story:<id>`, `?in=tag:<id>` or `?in=search:<query string>`: where
it was opened from. The canonical URL never has the parameter; it only changes what previous, next,
the filmstrip and Back mean. The page is static and renders the timeline neighbours; with `?in=` an
inline script sets `data-context-pending`, and `src/scripts/photo/context.ts` fetches the context and
rewrites the links (`lib/photo/context.ts` is the pure part). If the photo is not in the context, or
anything fails, the timeline neighbours stay. The filmstrip is a fixed page of 7 photos (5 on
mobile) with a moving outline (`stripPage` in `lib/photo/strip.ts`); both capacities are in the
markup and CSS shows one. Back goes through history when the visitor came from
the list, so the list's scroll position is restored (`lib/photo/trail.ts`).

One document shows many photos: `src/scripts/photo/step.ts` puts the `.page` of the next photo's page in place
of the current one, with the context already in it, and adds the history entry; Back and Forward between
photos take the same way. An arrow pressed while a photo is still on its way counts from that photo: the
step goes on to the one after it, with a history entry for each press, and the photo in between is not
shown; a held key waits for the photo instead. What `src/scripts/photo/index.ts` sets up for a photo lives as long as its visit: a
listener outside `.page` (window, document, shortcuts, preferences) takes the visit's `AbortSignal`.

### 5.8 View transitions and zoom

Navigation is ordinary full page loads. Native cross-document view transitions
(`@view-transition { navigation: auto }`) are a progressive enhancement; Astro's `<ClientRouter />`
is not used. One inline script (`lib/view-transition-script.ts`) names exactly one element
`photo-hero` at navigation time (the opened thumbnail, or the main image) so it morphs. One
Chromium quirk is handled there: when the new page is revealed before a cross-document transition
can start (typically a hidden document), Chromium rejects an internal promise with an
`InvalidStateError`; skipping is the right outcome, so the script only cancels that one unhandled
rejection (details in the script's header comment).

The info panel's show and hide is a same-document view transition (`src/scripts/photo/info-transition.ts`)
wrapped around the preference change through `wrapPreferenceChange` (`src/scripts/preferences`, the store's
`around` hook), so the toggle, the `i` key and the close button all animate. The photo (`photo-fit`)
and the panel (`info-panel`) get their names inline, and `data-info-vt` on `<html>` scopes the
keyframes in `styles/base.scss`, only while it runs, so they never meet the cross-document `photo-hero`.
Not used with reduced motion, while zoomed, below 769 px (a CSS rise instead) or without the API.

Zoom (`src/scripts/photo/zoom.ts` + `lib/photo/zoom.ts`): a CSS transform on the photo box. The 4096
variant is loaded when zooming starts; the scale at 100% is variant pixels / device pixel ratio /
fitted width. The view is clamped to the window (`visualViewport`, not
`innerWidth`: Chrome on Android enlarges that when content sticks out of the page), and the page clips the
zoomed photo so that it never widens the page. `zoom.ts` is the only writer of the zoom markers.

### 5.9 Other pieces

- **Navigation rail** (`data-rail`): full or compact column through `--rail-width`; tooltips are one
  shared popover of our own (`rail-tips.ts`).
- **Settings panel:** one dialog, centred from 769 px and a bottom sheet below by CSS alone;
  `overlays/sheet-drag.ts` lets a finger drag the sheet away (`lib/sheet.ts` decides when it closes). Loaded on first use.
- **Command palette:** a dialog with a text field and a list, the ARIA combobox pattern: the field keeps
  the focus and points at the active row with `aria-activedescendant` (`overlays/combobox.ts`; which
  keys move it and where to is `lib/listbox.ts`). Its data files are fetched on first open;
  what it lists is decided by `lib/palette/`. A row is a plain link (a page, an album or story, a
photo opened in the context of the typed query, the search results for the query or a facet, a
recent search) or a command (theme, a preference, opening the settings or the shortcuts dialog,
showing a whole group).
- **Map:** Leaflet 1.9.4 (bundled locally, imported only by the map page); standard OpenStreetMap
  raster tiles (URL and attribution in `lib/map/config.ts`); own grid clustering
  (`lib/map/cluster.ts`: grid cells, then a merge of near neighbours through neighbouring buckets,
  near-linear: 10,000 photos in about 20 ms) and markers only for the padded viewport.
- **Localization:** not implemented. All UI strings are in `src/i18n/en/`; the default locale will
  have no URL prefix, others `/<lang>/…`.

### 5.9a Downloads

The photo page's Download button is an `<a download href>` to the record's download file (a photo's JPEG, a
video's MP4), built at build time with `mediaUrl`. "Download all" is client code over three pure pieces:
`archiveEntries` (names), `writeArchive` (fetching and ordering) and `createZipWriter` (bytes). The ZIP writer
writes STORED entries with a data descriptor (the CRC is known only after the last byte), so nothing is held
back and no entry needs seeking; for an entry it decides ZIP64 from the declared size, because the descriptor
and the local header differ in size, and a file that grows past the classic limit beyond its declared size is an
error, not a corrupt archive. With `showSaveFilePicker` the sink is the file's writable stream (awaited, so a slow
disk throttles the reads); without it the chunks are kept and saved as a Blob. No dependency was added.
`tests/zip-archive.test.ts` checks the output with the system's `unzip -t` (skipped where it is absent), also with a
lowered ZIP64 threshold; `src/lib/download/zip.test.ts` has its own reader of the central directory.

### 5.10 The back/forward cache

A page left by a link may be kept whole and shown again by Back or Forward: the old document, with
no script run and no `storage` event for what changed meanwhile. `src/scripts/page-lifecycle.ts`
gives two hooks, `onPageLeave` (the page goes into the cache) and `onPageRestore` (it comes back).

- **On restore:** the preference store and the theme re-read storage and the cookie and re-apply the
  attributes on `<html>`, telling subscribers about what changed; a context request cut short by the
  leave (`data-context-pending`) is asked again.
- **On leave:** state that only makes sense while the visitor is there is dropped: the swipe offset
  and its pending navigation (a swipe slides the photo fully out of view before it follows the link),
  the zoom, an open overlay, the copy-link message, the timeline's found-photo outline.

Chromium in the end-to-end tests has its real cache disabled, so the specs dispatch the events by
hand (`leaveToCache`, `restoreFromCache` in `e2e/helpers.ts`); real Back/Forward behaviour is
covered by those hooks only as far as the events are the same.

## 6. Pipeline

Run locally (`pnpm pipeline`). Steps of `runPipeline` (`pipeline/pipeline.ts`):

1. **Scan** the content root (`scan.ts`): photos (`.jpg`/`.jpeg`), album folders (`YYYYMMDD - Title`).
2. **Collections:** read and parse each folder's markdown. Invalid markdown or duplicate ids stop
   the run before anything is written.
3. **Photos**, through a bounded pool (`pool.ts`): `processPhoto` per photo (below).
3b. **Videos**, only when the content root has any, one at a time after the photos: a capability check
   (ffmpeg, ffprobe, `libx264`, `aac`), the Lightroom catalogues opened once, `processVideo` per video
   (below), the catalogues closed.
4. **Cache:** `cache.json` is written (see failure semantics).
5. **Index:** build albums and stories, validate with the schema, write `index.json` atomically.
6. **Prune:** delete media files the index no longer references, then empty directories.
7. **Summary** (`cli.ts` prints it).

### Per photo (`photo-step.ts`)

`processPhoto` looks at the cache entry and decides between three outcomes: **reuse** (nothing
changed; only the folder placement is re-applied), **refresh metadata** (the EXIF mapping version
changed; media untouched) and **process** (read EXIF, encode every variant, the ThumbHash and the
download). All three assemble the `Photo` record through one `assemblePhoto`.

**The download** (`<year>/<id>.full.<hash8>.jpg`, `download` in the record: `path`, `bytes`, `width`,
`height`) is the file a visitor may save: the source at its own oriented size (no resize; exports are at most
4096 px), JPEG quality 80 with mozjpeg, progressive, sRGB, EXIF orientation applied to the pixels. It carries
metadata, and only this: `DateTimeOriginal` and `OffsetTimeOriginal` (from `takenAt`/`utcOffset`, the offset only
when known), and `Artist` and `Copyright` copied from the source's EXIF (else XMP `Creator`, `Rights` or IPTC
`CopyrightNotice`) when it has them, left out when it has not. No GPS, camera, lens, serial number, keywords,
title, caption, people, XMP, IPTC, ICC profile, thumbnail or maker notes; the structural EXIF tags a validator
asks for (version, components, colour space, pixel size, YCbCr positioning) are the only others. sharp
keeps no metadata of its own, and the EXIF block is built in `exif-segment.ts` instead of `withExif`, because libvips
writes every character outside ASCII as `?` (a `©` becomes `(C)`): the text goes in as UTF-8, as ExifTool writes it.
The leak check holds the file to this list ([access-control.md](access-control.md#the-leak-check)).

**Its `hash8`** is the first 8 hex of `sha256(JSON of [source hash, takenAt, utcOffset, download settings])`
(`downloadHash8`, `photo-variants.ts`). Like a variant's it follows the source bytes and the encoding settings,
but it is its own identity: `ENCODING_SETTINGS.download` (version, quality, mozjpeg, progressive) is left out
of `serializeSettings`, so changing it renames and rebuilds the downloads only and no variant, and changing the
AVIF or JPEG settings renames the variants and leaves the downloads alone. It also follows `takenAt` and
`utcOffset`, because they are inside the file: a corrected capture time gives a new name and a new file. It is
computed from the stored source hash, so the source is not read to know the name. Artist and Copyright follow the
source bytes and need no part in the name. A video has no download: its download is its MP4 rendition.

### Per video (`video-step.ts`)

A video is classified by extension (`.mp4`, `.mov`, `.m4v`); a `.mov` named like an image in its
folder is a Live Photo companion and is skipped. ffprobe decides whether it has a usable video stream
(no stream is an error for that item only). The record is `kind: "video"` with the poster frame in
`variants`/`thumbhash`, the displayed size of the rendition in `width`/`height`, and `video`
(duration, sources, sprite, audio).

- **Metadata.** The Lightroom catalogue is asked on every run (`lookupVideo`): the XMP stored there
  goes through the photo mapping (`mapMetadata`, via ExifTool reading it from a temporary `.xmp`), the
  file adds the capture instant and a GPS fix when the catalogue has none, and the privacy signals are
  the union of both. Not found, ambiguous, unavailable or no catalogue root, with nothing cached: private
  with the reason `needs-review` (`facts.needsReview`). Unavailable with cached catalogue values: those
  values, with a warning. `takenAt` is wall time plus offset (`video-taken-at.ts`).
- **Encoding.** The recipe of [video-plan.md](video-plan.md#pipeline) is built by pure functions
  (`buildEncodeArgs`): 1920x1080 (1080x1920 portrait) at most, never upscaled, even sizes, constant
  frame rate (the source's, at most 30; 30 for variable or nonsense rates), CRF 23, preset slow,
  tone mapping for HDR, every kind of metadata dropped. ffmpeg writes to a temporary folder inside
  the output folder; the file is checked (one H.264 stream, the planned size, the duration within
  0.5 s, no rotation left, ExifTool finds no GPS, dates, XMP or personal tags, `moov` before `mdat`)
  and only then renamed into place. A source that changes during the encode (size or hash differ
  afterwards) fails that item.
- **Poster and sprite** come from the rendition: the frame at 2 s (the middle under 4 s) goes through
  the photo path's variants and ThumbHash; nine frames at the middle of nine equal bins make a 3x3
  mozjpeg sprite (q60, then 50 and 40 while above 120 KB).
- **Names.** Every file of a video carries `hash8`, the first 8 hex of `sha256(source hash +
  encoding identity)`. The identity is the recipe version, preset, CRF, filter chain template and
  the ffmpeg version, so a new ffmpeg renames and re-encodes everything once.
- **Cache.** Three fingerprints: source (bytes), metadata (catalogue values, capture time, mapping
  version) and encoding. Outcomes: *reuse*; *metadata refresh* (only the metadata fingerprint changed,
  no encode); *repair* (a poster variant or the sprite is missing or cut short: made again from the
  rendition); *re-encode* (the source or the encoding changed, or the rendition is gone). The files
  of a video are pruned, and moved between the public and private roots, as one set
  (`artifactsOf`); a move checks the whole set first.

### Cache and incrementality

An entry holds the source hash, the settings hash, the metadata mapping version, the finished
`Photo`, the warnings, and the source's size and mtime. Reuse requires: same source hash, same
encoding settings, all media files present, same mapping version.

**The download is checked on its own.** A cached photo is *reused* when its variants are on disk; its download
is current when its name carries the `hash8` the source, the capture time and the settings call for and the file
is on disk with the recorded size. If not (a cache from before downloads, a file gone or cut short, a new
download quality or capture time), only the download is made again, from the source, without hashing it or
encoding a variant: the outcome is *repaired* (the summary says "N download made"). The record is then written
with it and the old download is pruned. A moved photo (another visibility or year) has its download renamed with
the rest.

**Hash fast path.** If the source's size and mtime equal the stored ones, the stored hash is trusted
and the file is not read (a re-run over 10,000 photos reads no photo). Otherwise the file is hashed;
a touched file with the same content is reused (and its fingerprint updated), changed content is
re-encoded. `--force` ignores the fast path and the cache. A cache written before the fast path
(no size/mtime) is upgraded transparently: the first run hashes, nothing is re-encoded. Encoding
needs the file read even on the fast path, because media names embed a hash of the bytes and the
settings (`hash8`).

Folder membership and markdown never touch the media: editing markdown re-renders collections
without re-encoding any image.

### Failure semantics

- Broken markdown or duplicate ids: hard error, nothing is written.
- A photo that fails (unreadable file, no capture time): the others continue; **`cache.json` is still
  written** so the work of the photos that succeeded is kept; the failed photo gets **no cache entry**
  (a stale entry could be trusted by the fast path and mask the failure next run); `index.json` is
  **not** rewritten and nothing is pruned, so the previous index stays valid. The run exits with an
  error listing the failures.

### Media spec shared with the site

`src/lib/media-spec.ts` fixes the AVIF long edges (400, 800, 1600, 2560, 4096), the JPEG edge (2048),
the roles (thumbnail 400, grid fallback 800, grid maximum 1600, cover source 1600, photo page maximum
2560, zoom 4096), the never-upscale rule (`avifLongEdges`) and the file names
`<year>/<photoId>.w<longEdge>.<hash8>.<ext>` and `<year>/<photoId>.full.<hash8>.jpg` (`downloadPath`), and
`artifactsOf` and `MEDIA_FILE_TAIL`. Encoding quality is not part of it (`photo-variants.ts`).
Changing any encoding setting changes `hash8` and so renames every media file; the upload step must
delete files that are no longer referenced (the pipeline prunes its own output).

| Purpose | Format | Long edge | Loaded |
|---|---|---|---|
| Grid thumbnail, filmstrip, palette, map | AVIF | 400 (and 800, 1600 in grid `srcset`) | In the feed |
| Photo page | AVIF | 400 to 2560 in `srcset` | On the photo page |
| Zoom | AVIF | 4096 | Only when the visitor zooms |
| Fallback / social image | JPEG | 2048 | `<img>` fallback, `og:image` |
| Placeholder | ThumbHash (about 25 bytes, in the index) | | Inline, before the image loads |
| Download | JPEG q80 (mozjpeg), the source's own size, date and credit only | the source's (at most 4096) | Only when the visitor asks for it |

**One rule for where media lives:** a photo's files are in the folder of the year of its capture
time. The site builds grid, filmstrip, palette and map URLs from `takenAt` (`media.ts`); the photo
page uses the stored paths; the two agree because the pipeline keeps the rule true (a metadata-only
refresh that moves the capture across a year renames the files, no re-encoding) and the index
schema rejects a path outside its capture year's folder.

A source smaller than a size skips it; the top AVIF and the JPEG are emitted at source size when the
source is smaller than their nominal size. AVIF is q50 for the thumbnail sizes and q55 for the rest,
JPEG q80. Sizes on disk depend on the photos: the end-of-run summary of `pnpm pipeline` prints the
count, average and total per variant for the real content (on one run of 116 photos the total
was about 140 MB, 6 files per photo, 1.2 MB each; treat that as an order of magnitude, not a
measurement). The download adds a seventh file of about **1.3 MB** a photo (measured on the owner's set:
about 170 MB for 133 photos), roughly doubling the media.

## 7. Content model

- **Content root:** a folder outside the repo (`CHRONICLE_CONTENT_DIR`).
- **Folder:** a sub-folder named `YYYYMMDD - Title` (or `YYYY-MM-DD Title`). Its photos always appear
  in the timeline. A folder is *public* only if it contains a markdown file (any name ending in
  `.md`; with several the alphabetically first is used and a warning is reported). Without markdown
  it is just a place to keep photos.
- **Album / story:** the markdown file of a folder. `type: event | place` (default `event`) makes an
  album (`/album/<id>/`); `type: story` makes a story (`/story/<id>/`). Id:
  `<slugified-title>-<yyyy-mm-dd>` from the front matter title and date (the folder date if absent),
  e.g. `rain-in-lisbon-2026-09-10`; non-Latin titles are transliterated. Albums and stories share one
  id space; a duplicate is a hard error.
- **Photo:** a `.jpg` in a folder or the root. Id: lowercased file name without extension, globally
  unique. `albumId` / `storyId` point to the public album or story of its folder (never both).

### Markdown format

YAML front matter (validated with Zod; unknown keys are ignored with a warning), then a body.

| Key | Meaning |
|---|---|
| `title` | required |
| `subtitle` | optional |
| `date` | ISO date; defaults to the folder date |
| `place` | optional text |
| `main-photos` | file name (with or without extension) or a list; the first that exists is the cover, default the first photo |
| `type` | `event` (default), `place`, `story` |
| `coordinates` | `lat,lon`; invalid values are ignored with a warning |

- **Albums:** the body is the description, rendered to HTML (paragraphs with bold, italic,
  strikethrough, links, inline code).
- **Stories:** ordinary markdown (headings shifted one level down, lists, quotes, links) mixed with
  Obsidian layouts (`pipeline/markdown/story-layout.ts`):
  - A *layout line* contains only `![[photo.jpg]]`, `![[photo.jpg | 30%]]` and at most one `[[]]` text
    slot, separated by spaces. Consecutive layout lines are the rows of one layout.
  - Cells without a width share what the explicit widths leave, equally; rows that overflow are scaled
    to 100%; explicit widths below 100% stay (the row is centred). The index stores the resolved
    percentage of every cell.
  - The text of a layout is the blockquote (`>`) right after it; with a `[[]]` slot, blank lines may
    come between. A slot on its own line puts the text below the photos. A blockquote after a layout
    without a slot goes below the photos.
  - A photo name is matched against the files of the story's own folder (any case, with or without
    extension). Unknown names are dropped with a warning, as are a slot without a blockquote and a
    second slot.
- Rendering uses `markdown-it` with `html: false`, unsafe link schemes refused and remote images
  disabled; the site inserts the pipeline's HTML as is.

### EXIF/XMP mapping

| Index field | Source tags, in priority order |
|---|---|
| `title` | XMP-dc:Title, IPTC:ObjectName |
| `description` | XMP-dc:Description, IPTC:Caption-Abstract, EXIF:ImageDescription |
| `alt` | XMP-iptcCore:AltTextAccessibility |
| `tags` | XMP-dc:Subject, IPTC:Keywords |
| `coverTags` | The tags of the photo that one of the keyword fields lists twice, or that a second keyword says twice ("street street") |
| `takenAt`, `utcOffset` | DateTimeOriginal + OffsetTimeOriginal, then CreateDate, then the date in the file name (with a warning) |
| `camera`, `lens` | Make, Model, LensModel |
| `exposure` | FocalLength, FocalLengthIn35mmFormat, FNumber, ExposureTime, ISO |
| `gps` | GPSLatitude, GPSLongitude (signed decimals) |
| `location` | Sublocation (XMP-iptcCore:Location), City, State, Country, with IPTC fallbacks |

`takenAt` is local wall-clock time (`2026-09-10T14:31:53`); the timeline sorts by it, newest first;
`utcOffset` is kept separately. Bump `METADATA_MAPPING_VERSION` (`photo-metadata.ts`) when the mapping
changes: cached photos are re-mapped without re-encoding.

### Access control in the data model

Each photo also has `people` (ids), `faces` (normalised rectangles), `visibility` and
`visibilityReasons`; albums and stories have `visibility` and, when unlisted, `unlistedSlug`; the
index has `people: {id, name, public}[]`. In `index.json` `accessPolicy` and an explicit `visibility` on every
photo, album and story are **required** (a missing one is an error, never "public"); only the cache
(`cache.json`) migrates an older entry by defaults, and an entry without its facts is refreshed, not reused
(the metadata mapping version went up: cached photos are refreshed, not re-encoded). The
index is the **full** truth and stays local; the audience filter (`src/lib/audience.ts`) is what
turns it into the public site. The media paths carry the audience (`u/<slug>/`, `private/`). See
[access-control.md](access-control.md).

### The index

`index.json` (format version 4, `INDEX_FORMAT_VERSION`; the access-policy version is separate) holds
every field of every photo (about 2 KB per photo) plus the collections; the site never ships it to the
browser whole (the timeline gets a compact per-year projection).

- `photos[]` records have a `kind`: `photo` (with `download: { path, bytes, width, height }`, required, the
  full-size JPEG above), or `video` (no `download`) with a `video` attachment (`duration`,
  `sources[]`, the 3 by 3 `sprite`, `hasAudio`; [video-plan.md](video-plan.md#data-model)). A video's
  poster frame fills `variants`, `thumbhash` and `color`, so covers, cards and the map treat it like a
  photo. `artifactsOf(record)` in `media-spec.ts` lists every media file of a record with its media
  root and role (`avif`, `jpeg`, `download`, `video`, `sprite`; photo: the AVIF variants, the JPEG and the download;
  video: the poster variants, `<id>.video.<hash8>.mp4` and `<id>.sprite.<hash8>.jpg`). The pipeline's cache reads
  a photo without `download` (an older cache), the index does not. Consumers that list files by hand are to move to it.
  An index of another format version is refused with "run `pnpm pipeline` again".

- `albums[]`: `id`, `dirName`, `title`, `subtitle?`, `date`, `place?`, `coordinates?`, `photoIds`
  (ascending by time), `coverId`, `type` (`event` | `place`), `descriptionHtml?`.
- `stories[]`: the same header fields (no `type`, no description) plus `blocks[]`: `{kind:"prose", html}`
  or `{kind:"layout", rows:[{cells:[...]}]}` where a cell is `{kind:"photo", photoId, widthPercent}`
  or `{kind:"text", html, widthPercent}`.

## 8. Testing strategy

- **Unit tests** (Vitest, next to the code as `*.test.ts`): pure logic in `src/lib`, the pipeline
  (including an integration test over real generated JPEGs in a temp directory), the preference store.
  `pnpm test`.
- **Source-scan and drift tests** (`tests/`): read the source to check what a type system cannot.
  `hotkeys-drift` (registry vs `onShortcut` registrations), `layout-constants` (TypeScript constants vs
  the same numbers in SCSS), `page-kinds` (page kinds used vs declared), `e2e-fixtures` (the fixture
  description vs the pipeline's naming), `docs` (commands and paths named in the docs exist). We prefer
  drift tests to code generation.
- **End-to-end tests** (Playwright, `e2e/`): run against a production build of a **synthetic content
  set** that a script generates (about 100 small JPEGs with EXIF/XMP, seeded and cached), so they need
  no private photos and do not change when the owner adds photos. `e2e/prepare.ts` generates the
  content, runs the pipeline into `.chronicle-e2e/`, builds into `.dist-e2e/` with its own Astro
  cache. What "hermetic" means here, exactly: the owner's `.chronicle/`, `dist/` and content root are
  not touched; Astro looks for `.env*` files in an empty folder (`CHRONICLE_ENV_DIR`, observed with a
  tracing preload: the repository's `.env` is not read at all, which was not the case before);
  variables already in the shell are inherited; and every browser request is checked by the shared
  fixture (`e2e/fixtures/test.ts`): the local preview server goes through, OpenStreetMap tiles are
  answered with a 1x1 PNG, anything else is blocked and fails the test. Expected values come from one
  fixture-description module (`e2e/fixtures/content.ts`), plus a set of hand-written cases with literal
  ids (search) so that the description's own matcher is not the only judge. A desktop Chromium
  project and a 375 px touch project are the gate; a WebKit smoke project (`pnpm test:e2e:webkit`)
  covers dialogs, focus, preferences, the back/forward cache and zoom. Chromium runs without its real
  back/forward cache, so those specs dispatch `pageshow`/`pagehide` by hand. No screenshots or
  baselines are kept.
- **Checks:** `pnpm lint` (ESLint with the import boundaries, Stylelint), `pnpm check` (`astro check`,
  `tsc`, `check:dead`).

## 9. Decisions and why

- **Static generation with Astro, no UI framework.** Pages are HTML; behaviour is small processed
  `<script>` modules. React is not installed. Reading never waits for JavaScript and first paint
  needs no hydration.
- **State in data attributes on `<html>`, restored by an inline script.** No flash of the wrong theme
  or grid, and CSS needs no JavaScript to apply state.
- **Preferences, shortcuts and media sizes have one source of truth** (`preferences-config.ts`,
  `shortcuts/registry.ts`, `media-spec.ts`) from which the rest is generated or derived; the layout
  numbers (`layout.ts`) exist twice, in TypeScript and SCSS, and a drift test checks the copies agree.
  Drift tests instead of code generation: a failing test is cheaper than a generator to maintain
  (see "How strongly each rule is held" for what each check can and cannot see).
- **Media outside the build.** A rebuild must stay fast at 10,000 photos and the media is immutable
  and cache-friendly (`hash8` in the name, one-year cache).
- **Compact tuples and per-year JSON** instead of shipping the index: the timeline renders the newest
  60 photos in HTML and fetches the rest by year as the visitor scrolls.
- **Search in the browser.** One static file, filtered client-side; no server, fine to about 10,000
  photos.
- **Full page loads with native view transitions**, not a client router: simpler, navigation is plain
  links, back/forward cache friendly (the pages that change state restore it on `pageshow`, see
  section 5.10).
- **Own marker clustering, OpenStreetMap tiles.** Leaflet 1.9.4 (2.0 is still alpha). Tiles are the
  only third-party request; acceptable because it happens only on `/map/`, carries no cookies or
  scripts, and openstreetmap.org is reachable from Russia. Swap `lib/map/config.ts` if the usage
  policy becomes a problem.
- **Native elements and small modules instead of a component library.** Dialogs and the sheet are
  native `<dialog>`, simple toggles are native buttons with `aria-pressed`, a choice out of a few is
  native radio buttons (`settings/segmented-control.astro`), the rail's tooltips are our own popover
  and the palette's list is our own combobox. `@ui-sdk/web`, a beta, did all of this at first: it
  weighed about 35 KB gzip for the palette alone, and working with it took more code than the parts
  that were used.
- **The pipeline shares only the schema and the media spec with the site** (lint-enforced), so the two
  cannot grow tangled.

### Deliberate non-goals and rejected abstractions

- **No UI framework or islands.** The interactivity is modest; a framework would cost more than the
  handful of modules it replaces.
- **No event bus.** Modules call each other through small typed APIs (the preference store, the overlay
  host, `onShortcut`); a bus would hide who listens to what.
- **No DI container.** The pipeline takes its config, logger, encoding settings and the few
  collaborators tests replace as plain arguments (`PipelineDeps`); nothing else is injected.
- **No CSS codegen.** Layout numbers needed in TypeScript are mirrored by hand and guarded by
  `tests/layout-constants.test.ts`.
- **No server, no database, no client-side router, no CDN.**

## 10. Status and roadmap

Done: pipeline (scan, EXIF, variants, cache, index), timeline with progressive loading, photo page
(info, zoom, swipe, context navigation), videos (badge and scrubbing in the grids, the player), albums, stories, search (palette and results), map,
settings, shortcuts, navigation rail, theme, hermetic end-to-end tests.

Not done:

- **Panoramas** wider than 4096 px (the pipeline handles them as ordinary photos; no special viewer).
- **PWA** (manifest, offline).
- **Localization** (strings are centralised; no routing or content variants).
- **Location-album map mode** (an album of type `place` has no map presentation of its own).
- **Hosting automation beyond FTPS** (`pnpm run deploy` uploads over FTPS with lftp, [publishing.md](publishing.md#deploying-with-pnpm-deploy); there is no CI deployment or rsync/SSH, the host has no SSH).

## 11. Design direction

- Visual style: the Figma "Design" page (pinstripes, gold accent, Nunito), echoing paulbu.com. The
  Dosis subset has no Cyrillic, so Cyrillic headings fall back to Nunito.
- Structure: wireframes in `docs/wireframes/` and the "Main ideas" notes: left navigation rail on
  desktop, bottom bar on mobile, no top menu bar, limited grid width.
- Minimalism modelled on Samsung Gallery and photos.sambecker.com: almost no chrome, the info panel is
  typography rather than cards, search is a command palette. The paulbu.com brand lives in the
  navigation rail and story headings; photo surfaces stay neutral.
