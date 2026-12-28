# Photo Chronicle

Personal photo gallery for photos.paulbu.com: a static Astro site (no server, no database, no UI
framework) fed by a local Node photo pipeline. Media is produced outside the Astro build.

Read [docs/architecture.md](docs/architecture.md) before changing structure (layers, module map,
runtime mechanisms, decisions). Tasks ("add a page / preference / shortcut / overlay / icon / variant
size / wire-format field / media kind", run the pipeline, run the tests): [docs/development.md](docs/development.md).
UI contract: [docs/ui-spec.md](docs/ui-spec.md). Export and naming rules:
[docs/photo-export.md](docs/photo-export.md). Owner's setup, publishing and sharing steps: [docs/guide.md](docs/guide.md). [docs/requirements.md](docs/requirements.md) is the
original brief (historical).

## Commands

- `pnpm dev` — Astro dev server (serves `.chronicle/media` at `/media`); the owner runs it on port 4321, never start another
- `pnpm demo` — the site on the generated end-to-end content, no content root needed (`e2e/prepare.ts`, then the dev server)
- `pnpm secret:new` — prints a random key for `CHRONICLE_SECRET` (`--hex` for the session secret)
- `pnpm pipeline` — process the content root into `.chronicle/` (incremental; `--force`, `--verbose`, `--concurrency N`)
- `pnpm build` — static public build to `dist/` (no media)
- `pnpm build:full` — the full build (private and unlisted photos included, `noindex`, no sitemap) to `dist-full/`; it is served only behind the login gate and writes only into the configured full-build root
- `pnpm share [--dev] add <album|story|photo> <id> [--days N] [--note text]` | `list` | `extend <share id> --days N` | `revoke <share id>` | `prune` — share links for people without an account: one private or unlisted item behind `/s/<id>`, 14 days by default and 90 at most, in `.chronicle-private/shares.json` (`--dev`: `.chronicle-private-dev/`), each build in `dist-shares/<id>/` (the id is printed only by `add` and `list`; [docs/access-control.md](docs/access-control.md#share-links-phase-3), [docs/publishing.md](docs/publishing.md#share-links))
- `pnpm build:shares [--dev]` — rebuilds every active share; needed after `pnpm pipeline` changes the index
- `pnpm publish:plan` — compares the public tree with the previous published manifest: lists to upload, to delete NOW (privacy) and to delete later; `--record` after the upload, `--rollback <manifest>` before a rollback ([docs/publishing.md](docs/publishing.md#the-publish-plan))
- `pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--keep-later] [--force-login] [--check]` (alias `pnpm ship`; bare `pnpm deploy` runs a built-in command of pnpm) — builds and publishes to the FTPS host with `lftp` in the order of publishing.md: privacy deletions, private side, public side, permissions, then the record (media that changes side is moved on the server, and superseded files, private media included, are removed after 7 days on every run unless `--keep-later`); password from the macOS Keychain (`photo-chronicle-ftp`), host from `CHRONICLE_FTP_HOST`/`CHRONICLE_FTP_USER`; ONE lftp session and login for the whole deploy, no retries, `mirror --parallel` and the connection limit from `CHRONICLE_FTP_PARALLEL` (1..4, default 3), a refused login stops at once and blocks a new deploy for 15 minutes unless `--force-login`; never test against the live host by hand in bursts: the host's firewall blocked an IP once ([docs/publishing.md](docs/publishing.md#deploying-with-pnpm-deploy), [if the host blocks your IP](docs/publishing.md#if-the-host-blocks-your-ip))
- `pnpm check:live` — a polite live check (`/`, `/robots.txt`, `/login/`, one private page and media path from the local index, `/gate.php`, plus a two-byte range request for a public video when the index has one: at most seven requests, one second apart, a PASS/FAIL table, exit 1 on failure); `pnpm run deploy --check` runs it after a deploy ([docs/publishing.md](docs/publishing.md#the-live-check))
- `pnpm preview` — preview `dist/`; `pnpm preview:local` — build with `dist/media` linked to the media folder, then preview
- `pnpm check` — `astro check`, `tsc --noEmit`, `pnpm check:dead` (unused exports and dictionary keys, export-level only; allowlist `scripts/check-dead.allowlist.json`). `astro check` needs a pipeline output: `.chronicle/`, or `node e2e/prepare.ts` and `CHRONICLE_OUT_DIR=.chronicle-e2e`
- `pnpm check:leaks` — scans `dist/` (after `pnpm build`) for anything private: non-public photo ids and hashes, people's names and ids, `media-private/` paths, stray unlisted slugs, share link ids and anything from `dist-shares/`, private files in the public media folder. It also rejects symlinks and special files and reads every public media file's metadata (`--skip-metadata` skips that). Run it before publishing; the e2e preparation and CI run it
- `pnpm test:php` — the PHP tests of the login gate (`gate/tests/`; `pnpm test` runs them too; needs `php`)
- `pnpm users [--dev] add|remove|list|revoke <login>` — the gate's users in `.chronicle-private/users.json` (`--dev`: `.chronicle-private-dev/`, the dev gate's own store); `pnpm gate:config` writes `config.php` and `gate.php` from `.env`; `pnpm gate:dev` runs the whole site behind the gate on port 4403 (with the dev store's shares) ([docs/development.md](docs/development.md#run-the-login-gate-locally))
- `pnpm lint` — ESLint (incl. import boundaries) and Stylelint
- `pnpm format` — Prettier
- `pnpm test` — Vitest (unit tests, drift tests in `tests/`)
- `pnpm test:e2e` — Playwright (Chromium and a 375 px touch project) against a synthetic content set it
  generates, builds and serves itself (port 4400). It does not touch `.chronicle/`, `dist/` or the content
  root, reads no repository `.env` (Astro's env folder is an empty one), and fails a test on any request to
  a non-local origin; shell variables are inherited. It also starts a `php -S` test server (port 4401, `gate/dev-router.php`) for the login gate's specs (`e2e/gate/`; needs `php`). `pnpm test:e2e:webkit` is a smoke run in WebKit (`test:e2e:webkit-gate`: the gate specs, best effort);
  `pnpm test:e2e:ui` is UI mode. Install browsers once with `pnpm exec playwright install chromium webkit`.

Configuration is in two files. `.env` (see `.env.example`) is for local development only: `CHRONICLE_CONTENT_DIR` (private photos, never modify
anything in it), `CHRONICLE_OUT_DIR`, `PUBLIC_MEDIA_BASE`, `CHRONICLE_SECRET` (key of the unlisted links; required
when a folder is unlisted). `.env.production` (see `.env.production.example`) holds the live site's settings (`CHRONICLE_SITE_URL`, `CHRONICLE_NOINDEX`, the session secret, the gate's private dir, the FTP host and user): `pnpm run deploy` and `pnpm gate:config` load it on top of `.env` and refuse to run without it, `pnpm share` prints the live link when it exists; a local tool never takes those keys from `.env` ([docs/publishing.md](docs/publishing.md#the-two-env-files)). The deploy also refuses a dirty git tree and records the commit. `CHRONICLE_AUDIENCE=full` is for `pnpm dev` (shows private photos locally) and `pnpm build:full`;
a build refuses it unless the output folder is its own, never `dist/`. `CHRONICLE_AUDIENCE=share` (with `CHRONICLE_SHARE_ID`) is for `pnpm share` builds only, into `dist-shares/<id>/site`.

## Layers (import boundaries and globals enforced by `pnpm lint`)

- `src/lib/**` is pure logic: no browser or Node globals (`window`, `document`, `navigator`, `localStorage`,
  `Buffer`, … three listed exceptions), no Astro modules, no Node built-ins, nothing from `src/lib/build`,
  `scripts`, `components`, `pages`, `layouts` (dynamic `import("…")` with a literal path included).
- `src/lib/build/**` is Node/build-only (`astro:content`).
- `src/scripts/**` runs in the browser: no `lib/build`, Node, components, pages, pipeline (static or literal dynamic imports).
- `pipeline/**` may import from the site only `src/lib/schema.ts` and `src/lib/media-spec.ts`.

## Single sources of truth (generated or derived from these; mirrors are drift-tested, see architecture.md "How strongly each rule is held")

- Keyboard shortcuts: `src/lib/shortcuts/registry.ts`. Handlers register with `onShortcut("<id>", …)`
  from `src/scripts/hotkeys.ts`; no key literals in handlers. Add/remove the entry with the handler
  (`tests/hotkeys-drift.test.ts`).
- View preferences: `src/lib/preferences-config.ts` (boot script, store and palette rows derive from it).
- Media variant sizes and file naming: `src/lib/media-spec.ts` (shared with the pipeline).
- Layout numbers mirrored in SCSS: `src/lib/layout.ts` (two copies; `tests/layout-constants.test.ts` compares the constants, not the layout).
- Storage keys other than the preferences': `src/lib/storage-keys.ts`. URLs of the JSON files: `src/lib/data-paths.ts`.
- Page kind: declared once as the `page` prop of the layout (`data-page` on `<html>`).
- UI strings: `src/i18n/en/`, a file per section (`import * as en from "@/i18n/en"`), never inline in components (Leaflet's own zoom control and attribution are third-party text).

## Access control (privacy-critical; [docs/access-control.md](docs/access-control.md))

- **All data access goes through the audience filter.** Pages, components, layouts, endpoints and scripts take
  photos, albums and stories only from `src/lib/build/chronicle.ts` (`getPhotos()` …), which applies
  `src/lib/audience.ts`. Never read the content collection or filter on `visibility`, `people`, `faces` or
  `unlistedSlug` anywhere else (`tests/audience-choke-point.test.ts`).
- The index must carry the current access-control policy version and an explicit `visibility` everywhere (no default to public); the owner's name is public only inside the author attribution string (`publicAuthorAttributions` in `src/i18n/en.ts`, an owner's decision); the same name anywhere else in `dist/` is a leak.
- Private photos' files live in `media-private/` and are never uploaded. People's names, ids and private
  paths must not reach `dist/`: run `pnpm check:leaks` after every `pnpm build`.
- **The login gate** (`gate/`, PHP 8.1 target, no dependencies) serves the full build to signed-in visitors
  ([docs/access-control.md](docs/access-control.md#the-login-gate-phase-2)) and a share's build to guests with a
  share link ([phase 3](docs/access-control.md#share-links-phase-3)). It is security code: small and
  explicit, every decision commented with its reason, every hostile case in a test table. `gate/htaccess` is
  the single definition of routing. Never commit `users.json`, `shares.json`, `config.php`, `.chronicle-private/`, `dist-full/` or `dist-shares/`.
- No real names or real photos' ids in the repository, tests, fixtures or logs: the fixtures use fictitious people.

## Conventions

- TypeScript strict. `type` over `interface`, no `any`, no `as` casts unless unavoidable, no enums.
  Validate data at every boundary (EXIF, JSON, front matter, `localStorage`): Zod in the build and the
  pipeline; small hand-written guards in the browser (the tuple decoders in `src/lib/wire.ts`,
  `grid/tuples.ts` and friends), which keeps Zod out of the bundles.
- Guard clauses and early returns. Named exports (default exports only where a tool requires them).
  kebab-case files and directories. Imports in the pipeline use explicit `.ts` extensions.
- No UI framework: plain `.astro` components and small `<script>` modules. Widgets are
  native elements (`<dialog>`, popover, radio buttons) and small modules of our own; no component library.
- Styling: scoped Astro `<style lang="scss">` and global SCSS in `src/styles/`; tokens from
  `src/styles/tokens.scss`, media queries via `src/styles/mixins.scss`. No Tailwind, no UI kits.
- No placeholders, TODOs or mock data: the pipeline output is the only data source.
- Tests: Vitest next to the code (`*.test.ts`) and in `tests/` for source-scan tests; Playwright in `e2e/`
  for user flows, with all expected values from `e2e/fixtures/content.ts` (plus the literal-id search cases),
  `test` from `e2e/fixtures/test.ts` (hermetic network), no fixed waits.
- Keep the dependency list short; justify every new dependency.

## Where things go

See [docs/development.md](docs/development.md): add a page, preference, shortcut, overlay, icon, variant
size, wire-format field, media kind; run and debug the pipeline; run the tests. The module map is in
[docs/architecture.md](docs/architecture.md#4-module-map).

## Commits

- Run `pnpm lint`, `pnpm check` and `pnpm test` before every commit and confirm each exits 0; run
  `pnpm build && pnpm test:e2e` after changes to pages, scripts, the pipeline or e2e.
- Atomic Conventional Commits with a scope, `type(scope): subject` (imperative, lowercase, no period,
  up to 50 chars) and up to three bullets. Commit only when asked. Never commit anything from the owner's
  content root.
