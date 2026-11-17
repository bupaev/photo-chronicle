# Photo Chronicle

Personal photo gallery for photo.paulbu.com: a static Astro site (no server, no database, no UI
framework) fed by a local Node photo pipeline. Media is produced outside the Astro build.

Read [docs/architecture.md](docs/architecture.md) before changing structure (layers, module map,
runtime mechanisms, decisions). Tasks ("add a page / preference / shortcut / overlay / icon / variant
size / wire-format field / media kind", run the pipeline, run the tests): [docs/development.md](docs/development.md).
UI contract: [docs/ui-spec.md](docs/ui-spec.md). Export and naming rules:
[docs/photo-export.md](docs/photo-export.md). [docs/requirements.md](docs/requirements.md) is the
original brief (historical).

## Commands

- `pnpm dev` — Astro dev server (serves `.chronicle/media` at `/media`); the owner runs it on port 4321, never start another
- `pnpm pipeline` — process the content root into `.chronicle/` (incremental; `--force`, `--verbose`, `--concurrency N`)
- `pnpm pipeline:test-metadata` — owner's local fixtures only (`pipeline/fixtures/`), not used by tests
- `pnpm build` — static build to `dist/` (no media)
- `pnpm preview` — preview `dist/`; `pnpm preview:local` — build with `dist/media` linked to the media folder, then preview
- `pnpm check` — `astro check`, `tsc --noEmit`, `pnpm check:dead` (unused exports and dictionary keys; allowlist `scripts/check-dead.allowlist.json`)
- `pnpm lint` — ESLint (incl. import boundaries) and Stylelint
- `pnpm format` — Prettier
- `pnpm test` — Vitest (unit tests, drift tests in `tests/`)
- `pnpm test:e2e` — Playwright against a synthetic content set it generates, builds and serves itself
  (port 4400; never touches `.env`, `.chronicle/`, `dist/`); `pnpm test:e2e:ui` for UI mode. Install the
  browser once with `pnpm exec playwright install chromium`.

Configuration is in `.env` (see `.env.example`): `CHRONICLE_CONTENT_DIR` (private photos, never modify
anything in it), `CHRONICLE_OUT_DIR`, `PUBLIC_MEDIA_BASE`.

## Layers (enforced by `pnpm lint`)

- `src/lib/**` is pure logic: no DOM, no Astro modules, no Node built-ins, nothing from `scripts`,
  `components`, `pages`, `layouts`.
- `src/lib/build/**` is Node/build-only (`astro:content`).
- `src/scripts/**` runs in the browser: no `lib/build`, Node, components, pages, pipeline.
- `pipeline/**` may import from the site only `src/lib/schema.ts` and `src/lib/media-spec.ts`.

## Single sources of truth

- Keyboard shortcuts: `src/lib/shortcuts/registry.ts`. Handlers register with `onShortcut("<id>", …)`
  from `src/scripts/hotkeys.ts`; no key literals in handlers. Add/remove the entry with the handler
  (`tests/hotkeys-drift.test.ts`).
- View preferences: `src/lib/preferences-config.ts` (boot script, store and palette rows derive from it).
- Media variant sizes and file naming: `src/lib/media-spec.ts` (shared with the pipeline).
- Layout numbers mirrored in SCSS: `src/lib/layout.ts` (`tests/layout-constants.test.ts`).
- Page kind: declared once as the `page` prop of the layout (`data-page` on `<html>`).
- UI strings: `src/i18n/en.ts`, never inline in components.

## Conventions

- TypeScript strict. `type` over `interface`, no `any`, no `as` casts unless unavoidable, no enums.
  Validate external data (EXIF, JSON, front matter) with Zod.
- Guard clauses and early returns. Named exports (default exports only where a tool requires them).
  kebab-case files and directories. Imports in the pipeline use explicit `.ts` extensions.
- No UI framework: plain `.astro` components and small `<script>` modules. Widgets with real behaviour
  use `@ui-sdk/web` Web Components (pinned, imported per component).
- Styling: scoped Astro `<style lang="scss">` and global SCSS in `src/styles/`; tokens from
  `src/styles/tokens.scss`, media queries via `src/styles/mixins.scss`. No Tailwind, no UI kits.
- No placeholders, TODOs or mock data: the pipeline output is the only data source.
- Tests: Vitest next to the code (`*.test.ts`) and in `tests/` for source-scan tests; Playwright in `e2e/`
  for user flows, with all expected values from `e2e/fixtures/content.ts`; no fixed waits.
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
