# Development guide

Task-oriented how-tos. Each names the exact files. For why things are shaped this way see
[architecture.md](architecture.md); for the UI contract see [ui-spec.md](ui-spec.md).

Before any change: `pnpm lint && pnpm check && pnpm test` must exit 0 (see
[Commits](#commits-and-pre-commit-checks)).

- [Add a page](#add-a-page)
- [Add a preference](#add-a-preference)
- [Add a keyboard shortcut](#add-a-keyboard-shortcut)
- [Add an overlay](#add-an-overlay)
- [Add an icon](#add-an-icon)
- [Add a media variant size](#add-a-media-variant-size)
- [Add a field to a wire format](#add-a-field-to-a-wire-format)
- [Add a photo field shown in the info panel and searchable](#add-a-photo-field-shown-in-the-info-panel-and-searchable)
- [Add a new media kind](#add-a-new-media-kind)
- [Add an album or a story](#add-an-album-or-a-story)
- [Add a person or change who can see what](#add-a-person-or-change-who-can-see-what)
- [Run and debug the pipeline](#run-and-debug-the-pipeline)
- [Run the tests](#run-the-tests)
- [The owner's local fixtures](#the-owners-local-fixtures)
- [Commits and pre-commit checks](#commits-and-pre-commit-checks)

## Add a page

1. Create `src/pages/<route>/index.astro` (or `[id].astro` with `getStaticPaths`). Wrap it in
   `AppLayout` (`src/layouts/app-layout.astro`; `BaseLayout` only for a page without the rail, like the
   photo page).
2. Pass the required `page` prop: `grid` (shows the justified photo grid: loads grid gestures and the
   `1`/`2`/`3` keys), `photo`, `map` or `other`. Pass `current` for the highlighted navigation section.
3. Page behaviour goes in a `src/scripts/<name>.ts` module imported from a `<script>` in the page.
   Page-specific styles are scoped in the `.astro` file; shared ones in `src/styles/`.
4. Every string goes in the dictionary, `src/i18n/en/<section>.ts` (a new section is also a line in
   `src/i18n/en.ts`); read it with `import * as en from "@/i18n/en"`. A script gets the sections it names
   and no others. A key nothing uses fails `pnpm check:dead`.
5. If it is a new navigation section: add it to `NavSection` and `NAV_ITEMS` in `src/lib/nav.ts`, an icon
   (see [Add an icon](#add-an-icon)) and the label in `en.nav`; the rail and the bottom bar render from
   that list. The palette's "Pages" group has its own keywords in `en.palette.pageKeywords`.
6. If it needs a new page kind: add it to `PAGE_KINDS` in `src/lib/shortcuts/registry.ts`, a page that
   declares it (`tests/page-kinds.test.ts` fails otherwise) and, if its shortcuts need a group, a group
   in the registry.
7. Add a page of the new type to `pageTypes()` in `e2e/helpers.ts` (the no-console-errors and
   no-horizontal-scroll specs run over it) and a spec for its behaviour.
8. **A page with the photo grid** needs more than `page="grid"`: the markup the grid code and the
   styles expect (`.tl-root` holding `.tl-month` sections with `.tl-heading` and `.tl-grid`, each
   photo an `.tl-item`, all produced by `renderMonth` / `renderItem` in `src/lib/timeline/markup.ts`
   and `src/lib/grid/markup.ts`), `import "@/styles/timeline.scss"`, and a script that calls
   `setUpGrid()` (`src/scripts/grid.ts`) so the `sizes` attributes follow the grid preferences and
   the gestures, the keys 1/2/3 and the video scrubbing work (see `src/components/collection/album-page.astro` and `src/scripts/search.ts`).
9. **A page whose photos open the photo page** (or the photo page's own kind) also needs its path in
   the view-transition script: `GRID_PATH` in `src/lib/view-transition-script.ts`, a regular
   expression of the routes whose thumbnails morph into the photo. It is a list because the new
   page decides at `pagereveal` from the *previous* URL, where no page kind is available.
10. Data a page script fetches: a static endpoint under `src/pages/data/` with its URL in `src/lib/data-paths.ts` (see
   [Add a field to a wire format](#add-a-field-to-a-wire-format)).

## Add a preference

1. Add an entry to `preferenceDefinitions` in `src/lib/preferences-config.ts`: `attribute`
   (`data-…` on `<html>`), `storageKey` (`pc:…`), `values`, `fallback`, and `on` for a two-state
   preference. The boot script and the store's types follow automatically.
2. Make CSS react to the attribute (`html[data-your-attribute="value"]` in the relevant SCSS).
3. Add the control to `src/components/settings/settings-content.astro` with
   `data-preference="<name>"` (each radio button of a `SegmentedControl` chooses its value, a range input sets the
   position, a checkbox the "on" state, a button toggles). Dictionary labels go in `en.settings` /
   `en.controls`.
4. Palette row (optional): add `<name>` to `en.palette.settings.preferences` in `src/i18n/en/palette.ts` with
   `values` (and `label` with `{value}` when it has more than two values) and `keywords`;
   `src/lib/palette/items.ts` builds the rows from the definitions. A key hint comes from
   `shortcutKey` there if the preference has a shortcut.
5. Code that reacts to changes: `subscribePreference("<name>", …)` from `src/scripts/preferences`.
   Nothing else needs editing for the palette: its settings snapshot is built from
   `PREFERENCE_NAMES`, and a page restored from the back/forward cache re-reads every preference
   by itself (`store.resync()`).
6. Tests: `src/scripts/preferences/store.test.ts` shows the fake-storage setup; the e2e settings specs
   (`e2e/settings.spec.ts`) cover controls and persistence.
7. Document the default and the control in `docs/ui-spec.md` (the defaults line under Principles and
   the settings section).

## Add a keyboard shortcut

1. Add an entry to a group in `src/lib/shortcuts/registry.ts`: `id`, `description` (a key of
   `en.shortcuts.actions`), `keys` (alternatives, each a combination of tokens), `handled`
   (`dispatcher`, `widget` or `gesture`), `appliesTo` page kinds if not global, `scope` or `toggles`
   for overlay keys.
2. Add the description to `en.shortcuts.actions` in `src/i18n/en/shortcuts.ts` (`registry.test.ts` fails on a
   missing or unused string).
3. For `handled: "dispatcher"` register the behaviour in `src/scripts/`:
   `onShortcut("<id>", handler, { when })` from `src/scripts/hotkeys.ts`. No key literals in handlers.
   `tests/hotkeys-drift.test.ts` fails if a dispatched shortcut has no handler or a handler names an
   unknown id. Overlay toggles (`toggles`) are registered by `src/scripts/overlays/init.ts`; do not
   register them yourself.
4. A label that names the key ("Settings (S)") comes from `shortcutKey` / `shortcutText`, never a
   literal.
5. Add a row to `docs/ui-spec.md` (Keyboard shortcuts) if it is user-visible, and an e2e check in
   `e2e/shortcuts.spec.ts`.
6. A key that is not a character needs a name: add it to `NamedKey` / `NAMED_KEYS` in the registry, to
   `NAMED` in `src/lib/shortcuts/match.ts` (what `KeyboardEvent.key` calls it), and to `en.shortcuts.keys`
   (`space` was added this way). A shortcut that must leave focused controls alone (Space on a button)
   passes `{ when }` and checks the focus itself, as `photo/keys.ts` does.

## Add an overlay

1. Create `src/scripts/overlays/<name>.ts` exporting `prepare(options?)` (async: imports, waiting for
   custom elements, data; no visible effect; resolves `false` when there is nothing to show), a
   synchronous `show(options?)` and `close()`; get its `<dialog data-dialog="<name>">` with
   `bindDialog("<name>")` (`bind-dialog.ts`). The host calls `show` only if the open was not closed or replaced while
   `prepare` was pending, so a module cannot show a dialog the host no longer tracks.
2. Add `{ id: "<name>", load: () => import("./<name>") }` to `overlays` in
   `src/scripts/overlays/registry.ts`.
3. Markup: a component under `src/components/` using `dialog-shell` (`dialog-shell.astro`), rendered in
   `src/layouts/base-layout.astro` next to the others. Triggers are plain elements with
   `data-overlay-trigger="<name>"`.
4. A key: add a shortcut with `toggles: "<name>"` (see above). `src/scripts/overlays/init.ts`
   registers it.
5. Code that must stand back while a modal is open asks `activeOverlay()` from
   `src/scripts/overlays/host.ts`. Add the module's `prepare`/`show`/`close` to the check-dead allowlist
   pattern if the tool flags them (`scripts/check-dead.allowlist.json` already covers
   `src/scripts/overlays/*.ts`).

## Add an icon

1. Add the SVG paths (24 px grid, 2 px stroke, round joins) to `iconPaths` in `src/lib/icons.ts`.
2. Use it with `<Icon name="…" />` (`src/components/icon/icon.astro`) or `svgIcon` in a pure module.
3. Icons for palette rows are chosen in `src/lib/palette/items.ts`.
4. A main navigation section (not a rail tool such as Search or Settings, which take the simple icon above) also needs a menu illustration: draw it on the 48 unit grid with the 1.5 stroke
   (`currentColor` only, under 2 KB) into `menuIconPaths` in `src/lib/menu-icons.ts` and name it in the
   item's `menuIcon` (`src/lib/nav.ts`); the rail and the bar render it with `<MenuIcon>`
   (`src/components/icon/menu-icon.astro`). Check it at 40 px and 30 px, light and dark.

## Add a media variant size

A size change renames every media file (the file name carries `hash8`, derived from the settings), so
the next pipeline run re-encodes everything and prunes the old files.

1. Add the edge to `AVIF_LONG_EDGES` in `src/lib/media-spec.ts`. The role constants there
   (`THUMBNAIL_EDGE`, `GRID_FALLBACK_EDGE`, `GRID_MAX_EDGE`, `COVER_SRC_EDGE`, `PHOTO_MAX_EDGE`,
   `ZOOM_EDGE`) are explicit values that must be members of the list
   (`src/lib/media-spec.test.ts`); change a role only on purpose.
2. Quality for the size: `avifQualityBySize` in `pipeline/photo-variants.ts` (sizes up to
   `SMALL_VARIANT_MAX_EDGE` are sharpened and use the lower quality).
3. Where the size is used: `gridEdges` / `photoPageEdges` in `media-spec.ts` decide the `srcset`s; the
   `sizes` attributes are in `src/lib/grid/sizes.ts`, `src/lib/photo/sizes.ts`,
   `src/lib/collection/sizes.ts`.
4. Update `pipeline/photo-variants.test.ts`, `src/lib/media-spec.test.ts`, `src/lib/media.test.ts`, the
   variant table in `docs/architecture.md` and the srcset lists in `docs/ui-spec.md`.
5. Run `pnpm pipeline --force` against the real content to see the new size and total (the summary
   prints per-variant counts and bytes), then sync the media folder.

## Add a field to a wire format

The grid tuple is shared by the timeline files, the search and the map records and the context files, so a field added to it
reaches all of them. Its last fields are `dir`, the media folder of a private or unlisted photo (empty for a public one): a client-built
thumbnail's URL needs it (`itemVariantUrl`, `thumbnailUrl`), so never build a media URL from the id alone. `duration`
follows it (0 for a photo); `decodeTuple` and the search and map decoders accept the length before `duration` existed.

1. Add the field to `GridItem` (`src/lib/grid/item.ts`), fill it in `src/lib/build/photo-item.ts` (the build-side photo to item projection).
2. `src/lib/grid/tuples.ts`: the `TimelineTuple` type, `TUPLE_FIELDS`, `encodeTuple`, `decodeTuple`
   (validation of what the browser receives). `TUPLE_LENGTH` follows `TUPLE_FIELDS`.
3. Records that extend the tuple (`src/lib/search/records.ts` with `SEARCH_FIELDS`,
   `src/lib/map/records.ts`: the format and the browser decoder) start their own fields at
   `TUPLE_LENGTH`; a field only for one record goes there instead. The build side that fills a record
   from a `Photo` is `src/lib/build/search-record.ts` and `src/lib/build/map-record.ts`.
4. If the field comes from the index, add it to `src/lib/schema.ts` and to the pipeline
   (`pipeline/photo-metadata.ts`; bump `METADATA_MAPPING_VERSION` when the mapping of existing photos
   changes so cached photos are re-mapped without re-encoding).
5. Endpoints: `src/pages/data/*.json.ts` encode through these functions.
6. Tests: `src/lib/grid/grid.test.ts`, `src/lib/search/search.test.ts`, `src/lib/map/map.test.ts`.

## Add a photo field shown in the info panel and searchable

Example: a new EXIF/XMP value (say a `film` stock) that the info panel shows and free-text search finds.

1. **Schema.** Add the field to `photoMetadataSchema` in `src/lib/schema.ts`, **as `.optional()`**
   (see the cache note below). A new type goes through Zod here; the site and the pipeline share it.
2. **Read it.** Add the raw tag to `RawExif` in `pipeline/photo-metadata.ts` and read it in
   `toRawExif` in `pipeline/exif-reader.ts` (ExifTool tag name).
3. **Map it.** Fill the field in `mapMetadata` (`pipeline/photo-metadata.ts`), with a test in
   `pipeline/photo-metadata.test.ts`, and **bump `METADATA_MAPPING_VERSION`**: cached photos are
   then refreshed (EXIF re-read, nothing re-encoded) and the field appears for the existing ones.
4. **Info panel.** A row in `src/components/photo/info-panel.astro` (rows without data are not
   rendered), its label in `en.photo` in `src/i18n/en/photo.ts`, any formatting in
   `src/lib/photo/format.ts`.
5. **Searchable.** Add the value to `searchText` in `src/lib/build/search-record.ts` (the normalised
   text free-text queries match) and extend its test in `src/lib/search/search.test.ts`.
6. **Only if needed:** a *separate field of the search record* (so the browser can show or filter
   on it, like `camera`) goes into `SEARCH_FIELDS` and `decodeRecord` in
   `src/lib/search/records.ts` and `toSearchRecord`, and changes the wire format: see
   [Add a field to a wire format](#add-a-field-to-a-wire-format) and the note on publishing a format
   change in [publishing.md](publishing.md#the-upload-order). A **facet** (a chip and a palette group,
   like country or lens) additionally needs the query parameter in `src/lib/search/query.ts`, the
   matching in `src/lib/search/match.ts`, the palette rows in `src/lib/palette/items.ts` and the
   labels in `en.search` / `en.palette`.
7. Tests: the mapping, `searchText`, an e2e check of the info panel (`e2e/`), and, if the fixtures
   should carry it, `e2e/fixtures/content.ts` and `build-content.ts`.

**What the cache does when the schema changes.** `cache.json` stores the finished `Photo` of every
photo and is validated against `photoSchema` as a whole. A *required* field added to the schema fails
that validation for the file, the cache is treated as empty and **every photo is encoded again**
(minutes for 10,000 photos, and it is not announced). An *optional* field leaves the cache valid;
the mapping-version bump then fills it in without touching the media. Both are pinned by tests in
`pipeline/cache.test.ts`. If a field has to be required, add it optional first, refresh, and tighten
it in a later change once the index has it everywhere.

## Add a new media kind

What video (or any non-photo kind) would touch. The photo-specific steps are named as such
(`photo-*.ts`) so a new kind has an obvious place beside them; the schema's `kind` (`photo` | `video`)
and `artifactsOf` (the file inventory of a record) are in place for video (see
[video-plan.md](video-plan.md)).

Pipeline:

1. `pipeline/scan.ts`: `classifyFile` maps an extension to a kind (`photo`, `ignored`, `unsupported`);
   `SourcePhoto` and `addPhoto` become generic or get a sibling.
2. A step next to `pipeline/photo-step.ts` (`processPhoto` is the model: decide reuse / refresh /
   process, assemble the record), with its own encode and settings modules next to
   `photo-encode.ts` and `photo-variants.ts`, and metadata mapping next to `photo-metadata.ts`.
3. `pipeline/pipeline.ts`: `processPhotos` dispatches on the kind; `buildIndex` / `buildCollections`
   in `pipeline/collections.ts` place the records.
4. `pipeline/cache.ts`: the cache entry holds a `photoSchema`; it needs a union. `variantPaths` and
   the prune set in `pipeline.ts` must list the new files; `pipeline/summary.ts` counts variants.
5. `src/lib/media-spec.ts` (file naming and extensions) and the `mediaPath` pattern in
   `src/lib/schema.ts` (it only allows `.avif`/`.jpg`).

Schema and site:

6. `src/lib/schema.ts`: the record (a discriminated union in `photos`) and the cross-reference checks in
   `chronicleIndexSchema`.
7. `src/lib/grid/item.ts`, `src/lib/build/photo-item.ts`, `src/lib/grid/tuples.ts` (the wire format needs the kind), item markup in
   `src/lib/grid/markup.ts`.
8. Photo page: `src/components/photo/photo-page.astro` (routes in `src/pages/photo/[id].astro`), `src/components/photo/photo-image.astro`,
   `info-panel.astro`, zoom (`src/lib/photo/zoom.ts`, `src/scripts/photo/zoom.ts`) and the keys.
9. Search and map records, palette items, story cells, if the kind appears there.
10. `integrations/chronicle-media.ts`: add the content type for the new extension.
11. Hosting: video files are large; check the 50 GB disk budget (inodes are not the issue).
12. E2E: the generator `e2e/fixtures/build-content.ts` and the description `e2e/fixtures/content.ts`.

## Add an album or a story

For the content author; export rules, naming and metadata are in [photo-export.md](photo-export.md).

1. Put the exported JPEGs in a folder named `YYYYMMDD - Title` in the content root.
2. Add a markdown file to the folder (any `.md` name) with front matter (`title` required; `type:
   event | place | story`, `subtitle`, `date`, `place`, `main-photos`, `coordinates`); the format is
   in [architecture.md](architecture.md#markdown-format).
3. Album: the body is the description. Story: the body is markdown plus layout lines such as
   `![[photo.jpg | 30%]] [[]]` followed by a `>` quote.
4. Run `pnpm pipeline`; read the warnings (unknown photo names, unsupported files, invalid
   coordinates). A folder without markdown stays unpublished: its photos are in the timeline only.

## Add a person or change who can see what

Concepts and rules: [access-control.md](access-control.md).

- **Allow a person in public photos:** add them to `people.yaml` in the content root (format:
  `docs/people.example.yaml`) with `public: true`, and run `pnpm pipeline`. Photos move between the
  media roots by rename, nothing is encoded again. The end of the pipeline run lists the names it
  found that the file does not.
- **Make a photo private:** the Lightroom keyword `private`. **An album or story:**
  `visibility: private` or `unlisted` in its front matter (unlisted needs `CHRONICLE_SECRET`).
- **Never filter in a page, component or script.** Data comes from `src/lib/build/chronicle.ts`,
  which applies the audience filter (`src/lib/audience.ts`); a new page or endpoint uses
  `getPhotos()` and friends and nothing else. A new place that shows photos needs no policy of its own.
- Run `pnpm check:leaks` after `pnpm build` (the end-to-end preparation and CI do). Run it on the real
  content before publishing.
- Local look at everything: sign in on `pnpm dev` with a user of `pnpm users`, or start it with
  `CHRONICLE_AUDIENCE=full pnpm dev`. A full *build* (`pnpm build:full`,
  into `dist-full/`) is for the login gate and is refused anywhere else; see
  [Run the login gate locally](#run-the-login-gate-locally).

## Run and debug the pipeline

```
pnpm pipeline                  # incremental, uses CHRONICLE_CONTENT_DIR / CHRONICLE_OUT_DIR from .env
pnpm pipeline --verbose        # one line per photo: processed / reused / refreshed
pnpm pipeline --force          # ignore the cache and the hash fast path, re-encode everything
pnpm pipeline --concurrency 2  # photos in parallel (default: half the CPUs)
```

- The summary prints counts (processed, reused, refreshed, removed), per-variant sizes, elapsed time and
  warnings. A second run over unchanged content should report `0 processed` and take well under a second
  for hundreds of photos (no source is read).
- A failed photo is listed with its file and reason; `index.json` stays as it was. Fix the photo and
  re-run: successful photos are not redone.
- `.chronicle/cache.json` can be deleted at any time, but the next run then **re-encodes every
  photo**: without a cache entry a photo counts as new (the media files that exist are not looked
  at, and the same names are written again). It is the slow path, minutes for 10,000 photos.
  Deleting `.chronicle/media` makes the next run re-encode what is missing (the cache lists the
  variant files and checks that each exists).
- Never write into the content root; the pipeline only reads it.
- To try the pipeline without private photos: `node e2e/prepare.ts` runs it over the synthetic set
  into `.chronicle-e2e/`.
- Tests: `pipeline/pipeline.integration.test.ts` (real JPEGs in a temp dir), `pipeline.incremental.test.ts`
  (what is read and encoded when things change), unit tests next to each module.

## What `pnpm check:dead` does and does not see

`scripts/check-dead.ts` reports exports that no other file imports and dictionary keys
(`src/i18n/en/`) that no file names. It is **export-level, not reachability**: a function exported and
imported by something that is itself unused counts as used; **tests count as consumers**, so an
export used only by its test passes; dictionary keys are found by a regular expression over `en.<path>` chains in the source, so a key
reached through a variable is not seen as used (it needs an allowlist entry) and a mention in a
comment counts as use.
Entries that are used in ways it cannot see (Astro route exports, overlay modules loaded by dynamic
`import()`, tool configs) are in `scripts/check-dead.allowlist.json` with a reason. Treat a clean
run as "no obviously dead exports", not as proof.

## Run the login gate locally

The gate is PHP (`gate/`, 8.1 or newer; the live host's version is the target), tested with PHP
installed locally (`php -v`; Homebrew's `php` is fine). Nothing in it needs Composer.

- `pnpm users --dev add <login>` (once; password asked without echo, 12+ characters) writes
  `.chronicle-private-dev/users.json`, the dev gate's own store; `pnpm users add <login>` (without
  `--dev`) is the live host's `.chronicle-private/users.json` and is never read by `gate:dev`.
  `pnpm gate:config` is for the live host (it needs the `.env.production` values in
  [publishing.md](publishing.md#the-login-gate)); `gate:dev` makes its own config.
- `pnpm gate:dev` builds the public site and the full site into `.gate-dev/` (not `dist/`), and serves
  them with `php -S 127.0.0.1:4403 -t .gate-dev/public gate/dev-router.php`: the same gate code as on
  the host, the same routing, with the real content from `.env`. Sign in at `/login/` with the dev user you
  made. It has its own session secret (`.chronicle-private-dev/session-secret`, made on the first run;
  or `CHRONICLE_DEV_SESSION_SECRET`) and **refuses to start with the production `CHRONICLE_SESSION_SECRET`
  or `CHRONICLE_SECRET`**, so a cookie of the local gate is worth nothing on the live one. Chromium and
  Firefox keep the Secure cookie on `127.0.0.1`; Safari does not. Stop with Ctrl-C.
- **Share links.** `pnpm share --dev add album <id>` (or `story`, `photo`) writes
  `.chronicle-private-dev/shares.json` and builds the share into `dist-shares/<id>/`; `pnpm gate:dev` rebuilds
  the dev store's active shares with its run and serves them from there, so `http://127.0.0.1:4403/s/<id>` (the
  link `add` prints) works locally. `pnpm share [--dev] list|extend|revoke|prune` and `pnpm build:shares [--dev]`
  are described in [publishing.md](publishing.md#share-links); a build prints no share id. A share build is
  `CHRONICLE_AUDIENCE=share` (refused in `astro dev`), only into `dist-shares/<id>/site`
  (`CHRONICLE_SHARES_DIST_DIR` for another root).
- `CHRONICLE_AUDIENCE=full pnpm dev` (and a preview of the full build) listens on `127.0.0.1` only,
  prints a warning banner, and refuses `--host` or `server.host`. A full build must write exactly into
  the full-build root (`dist-full/`, or `CHRONICLE_FULL_DIST_DIR`), which may not be a link or lie in
  `dist/`, `public/` or the media folder.
- **The routing is `gate/htaccess` and nothing else.** `gate/dev-router.php` reads that file with
  `gate/dev/rewrite.php`, a small interpreter that throws on any directive it does not know, so
  local routing cannot silently differ from what Apache does. Add a rule there and a row to
  `gate/tests/routing_test.php` together. What it cannot show is the host's Apache or LiteSpeed.
- **Where things are:** `gate/lib/*.php` (the code, one concern per file: `token`, `next`, `paths`,
  `users`, `shares`, `config`, `ratelimit`, `http`, `handler`), `gate/gate.php` (the entry point written by
  `gate:config`), `gate/htaccess`, `gate/dev/` and `gate/dev-router.php` (local only, never
  deployed), `gate/tests/` (the PHP tests), `scripts/users.ts`, `scripts/gate-config.ts`, `scripts/publish-plan.ts` (`publish-lib/`), `scripts/secret-new.ts`,
  `scripts/gate-dev.ts` with `scripts/gate-lib/`, `scripts/share.ts`, `scripts/build-shares.ts`,
  `src/lib/shares.ts`, `src/lib/safe-next.ts` and `src/pages/login/`.
- **Tests.** `pnpm test:php` runs `gate/tests/run.php`, a tiny harness (no PHPUnit: nothing to
  install, a hundred lines, a failing warning is a failing test). `pnpm test` runs it too through
  `tests/gate-php.test.ts`, which also fails if `php` is missing, lints every file, and rejects
  features newer than PHP 8.1. A hostile-input table lives in each of `paths_test.php`,
  `next_test.php` (shared with `tests/safe-next.test.ts` through `gate/tests/next-cases.json`),
  `token_test.php`, `handler_test.php`, `shares_test.php` (the share-link cases; the share-id table
  `gate/tests/share-id-cases.json` is shared with `tests/share-id.test.ts`) and `routing_test.php`. The Node side, including that the
  hashes `pnpm users` makes are accepted by PHP's `password_verify` (asked of the local `php`), is
  in `scripts/gate-lib/*.test.ts`.
- **E2E.** `pnpm test:e2e` also starts `php -S` on port 4401 with the dev router over the e2e public
  build, with the e2e full build as the private site and a private folder made for the run in
  `.chronicle-e2e/gate/` (`e2e/gate-server.ts`), and runs `e2e/gate/*.spec.ts` in the `gate` project
  (Chromium). The tests run in parallel from one address, so the test server takes the client address
  from the `X-E2E-Client-IP` header (the gate's `client_ip_header` option, trusted from the local machine as the "proxy") and each test sends its own;
  the default of `REMOTE_ADDR` is covered by the PHP tests. Raw requests use node's `http`, which
  sends paths verbatim (`%2e%2e`, `%00`), and the specs make their own tokens from the documented
  format. The `.htaccess` headers and LiteSpeed are not exercised. `e2e/prepare.ts` also makes the
  share links of `e2e/gate/shares.spec.ts` (fictitious ids from `e2e/gate-env.ts`: a private album, a
  private photo, a public story with a private photo and an expired share) with the code `pnpm share` uses, into
  `.chronicle-e2e/shares/` and `.dist-e2e-shares/`.
- **Adding a gate rule or a hostile case:** put the case in the table of the file that owns the
  decision, make it fail, then change the code. Every security decision in `gate/lib/` has a comment
  that says why.

## Run the tests

| Command | What it runs |
|---|---|
| `pnpm test` | All Vitest tests: unit tests next to the code, drift and source-scan tests in `tests/`, and the PHP tests of the login gate (`pnpm test:php` alone) |
| `pnpm test:e2e` | Playwright against the synthetic content (below) |
| `pnpm test:e2e:decode` | The video player specs and the real-decode smoke test in branded Chrome (`chrome` project, defined only where Chrome is installed; `CHRONICLE_E2E_CHROME=0` turns it off). WebKit runs them too |
| `pnpm test:e2e:ui` | The same in Playwright's UI mode |
| `pnpm check` | `astro check`, `tsc --noEmit`, `check:dead` |
| `pnpm lint` | ESLint (including import boundaries) and Stylelint |

- **Drift tests** (`tests/`) read the source: `hotkeys-drift` (shortcut registry vs the `onShortcut`
  ids found in the source), `layout-constants` (mirrored TypeScript and SCSS constants, not computed
  layout), `page-kinds`, `e2e-fixtures`, `e2e-isolation`, `gate-ignored`, `fonts`, `docs` (the `pnpm` scripts, repo
  paths, relative links and heading anchors named in the docs exist; not that what they say is
  true). They show that two copies agree, no more. When one fails, fix the side that is wrong, not
  the test.
- **E2E setup.** Install the browser once: `pnpm exec playwright install chromium`. `pnpm test:e2e`
  starts `e2e/prepare.ts`, which (1) generates the synthetic content in `e2e/.content/` with
  `e2e/fixtures/build-content.ts` (about 90 JPEGs with EXIF/XMP, seeded; rebuilt only when the
  generator, `e2e/fixtures/content.ts` or `e2e/fixtures/markdown/` changed; `node
  e2e/fixtures/build-content.ts --force` rebuilds), (2) runs the pipeline into `.chronicle-e2e/`
  (incremental), (3) builds the site into `.dist-e2e/` with its own Astro cache, then serves it with
  `astro preview` on port 4400. The owner's `.chronicle/`, `dist/` and content root are not touched,
  and Astro reads `.env*` files from an empty folder (`CHRONICLE_ENV_DIR` in `e2e/env.ts`, used by
  `astro.config.mjs` as Vite's `envDir`), so the repository's `.env` is not read at all (checked by
  tracing file reads). Variables already set in your shell are still inherited. The generated
  folders are gitignored.
- **Network.** Specs import `test` from `e2e/fixtures/test.ts` (lint forbids the plain Playwright
  one): requests to `localhost` pass, OpenStreetMap tiles get a 1x1 PNG, any other request is
  blocked and fails the test, with the URL in the message. Specs do not stub tiles themselves; the
  fixture does it for every test.
- **WebKit.** `pnpm exec playwright install webkit` once, then `pnpm test:e2e:webkit`: a smoke run
  of the dialog, focus, preference, back/forward cache and zoom specs and the phone sheet. It is
  not part of `pnpm test:e2e`, which runs the Chromium and touch projects only.
- **`pnpm check` needs a pipeline output.** `astro check` loads the content collection, which reads
  `index.json`. With your content in `.chronicle/` it just works; on a machine without it (CI, a
  fresh clone) run `node e2e/prepare.ts` and then `CHRONICLE_OUT_DIR=.chronicle-e2e pnpm check`.
  `.github/workflows/ci.yml` does exactly that.
- **Writing specs.** Take every id, title, count and query from `e2e/fixtures/content.ts`; shared
  selectors live in `e2e/helpers.ts`. Prefer roles, labels and `data-` attributes; wait for conditions
  (`expect(...).toHave…`, `expect.poll`), never fixed timeouts. When the content description
  changes, `tests/e2e-fixtures.test.ts` checks it stays consistent with the pipeline's naming.
- The dev server (`pnpm dev`, port 4321) and `pnpm preview:local` use the real content from `.env` and
  are independent of the e2e setup.

## Build environment variables

- `CHRONICLE_SITE_URL` (default `https://photos.paulbu.com`): the site's absolute https origin, no path. It is
  Astro's `site` (canonical and `og:` URLs, the sitemap) and the `Sitemap:` line of robots.txt. Parsed and
  validated by `src/lib/build/site-env.ts`; an invalid value fails the build. The theme-cookie domain
  (`THEME_COOKIE_DOMAIN`) is deliberately not derived from it.
- `CHRONICLE_NOINDEX=1`: the live site while it is being tested. Meta robots `noindex, nofollow` on every page of every
  audience, no sitemap, robots.txt `Disallow: /` (generated by `src/pages/robots.txt.ts`). Only `1` or unset.
  See [The two env files](publishing.md#the-two-env-files).
- Both are read from the process environment only (`src/lib/build/site-env.ts`), never from `.env`: they belong to the
  live site, so `pnpm run deploy` and `pnpm gate:config` get them from `.env.production`, loaded on top of `.env`, and a
  plain `pnpm build` or `pnpm dev` is local (default URL, no noindex). `CHRONICLE_SITE_URL` is also the gate's
  origin and the share links' base.

## The owner's local fixtures

`pipeline/fixtures/` reproduces the owner's local development content (private photos):
`test-metadata.json` and `apply-test-metadata.ts` (`pnpm pipeline:test-metadata`) write titles,
descriptions, keywords and places into those photos' metadata, and `test-content/` holds the album
and story markdown to copy by hand into the matching folders of the content root. Only one test touches
it: `apply-test-metadata.test.ts` checks how the script builds its ExifTool arguments; no test uses the
photos or the markdown. The end-to-end and integration tests use synthetic content (`e2e/`, temporary
folders). Keep these files while the owner's content root depends on them.

## Commits and pre-commit checks

- Run `pnpm lint`, `pnpm check` and `pnpm test` before every commit and confirm each exits 0. Run
  `pnpm build && pnpm test:e2e` after changes to pages, scripts, the pipeline or the e2e setup.
- Atomic commits, one logical change each, Conventional Commits with a scope:
  `type(scope): subject` (imperative, lowercase, no period, up to 50 characters), then up to three
  bullets on what and why. Types in use: `feat`, `fix`, `refactor`, `test`, `docs`, `build`, `style`,
  `chore`, `perf`.
- Nothing from the owner's content root is ever committed; generated folders (`.chronicle/`,
  `.chronicle-e2e/`, `.dist-e2e/`, `e2e/.content/`, `dist/`) are gitignored.

## Secrets, the publish plan and the WebKit run

- `pnpm secret:new` prints a fresh random key for `CHRONICLE_SECRET` (the pipeline refuses one shorter
  than 32 bytes or with an obvious pattern, without printing it); `pnpm secret:new -- --hex` makes the
  hex form `CHRONICLE_SESSION_SECRET` wants. They must differ.
- `pnpm publish:plan` (see [publishing.md](publishing.md#the-publish-plan)) needs a build and the
  pipeline output; its tests are in `scripts/publish-lib/plan.test.ts`.
- An index written before the current access-control policy, or one without an explicit `visibility`,
  fails `astro build`, `astro check` and `pnpm check:leaks`: run `pnpm pipeline` (a policy change
  re-reads the metadata without re-encoding). `pnpm check:leaks --skip-metadata` skips the ExifTool
  read of every media file (slow on a large library) and is for quick local runs only.
- `pnpm test:e2e:webkit-gate` runs the gate specs in WebKit, best effort: WebKit does not store the
  Secure `__Host-` cookie on plain `http://127.0.0.1`, so the specs that drive a signed-in browser fail
  there while the raw-HTTP ones pass (measured: 15 passed, 8 failed). It is not part of `pnpm test:e2e`.
