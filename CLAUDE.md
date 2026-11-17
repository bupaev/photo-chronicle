# Photo Chronicle

Personal photo gallery for photo.paulbu.com: a static Astro site fed by a local photo
pipeline. Read [docs/architecture.md](docs/architecture.md) before changing structure;
product requirements are in [docs/requirements.md](docs/requirements.md), export rules in
[docs/photo-export.md](docs/photo-export.md).

## Commands

- `pnpm dev` — Astro dev server (serves `.chronicle/media` at `/media`)
- `pnpm pipeline` — process the content root into `.chronicle/` (incremental)
- `pnpm build` — static build to `dist/` (no media)
- `pnpm preview:local` — build, symlink `dist/media` to the media folder, `astro preview`
- `pnpm check` — Astro + TypeScript checks and `pnpm check:dead` (unused exports, unreferenced dictionary keys; allowlist in `scripts/check-dead.allowlist.json`)
- `pnpm lint` — ESLint + Stylelint
- `pnpm test` — Vitest
- `pnpm test:e2e` — Playwright Test (`e2e/`) against `pnpm preview:local` on port 4400 (it builds
  first; `pnpm test:e2e:ui` opens the UI mode). Install the browser once with
  `pnpm exec playwright install chromium`. Reports go to `playwright-report/` and
  `test-results/` (gitignored); no screenshots or baselines are committed.

Configuration is in `.env` (see `.env.example`): `CHRONICLE_CONTENT_DIR`, `CHRONICLE_OUT_DIR`.

## Conventions

- TypeScript strict. `type` over `interface`, no `any`, no `as` casts unless unavoidable,
  no enums. Validate external data (EXIF, JSON, front matter) with Zod.
- Guard clauses and early returns. Named exports. kebab-case files and directories.
- React 19 islands only where interaction needs them; plain `.astro` otherwise.
- Styling: SCSS Modules (`*.module.scss`) or scoped Astro styles, tokens from
  `src/styles/tokens.scss`, media queries via `src/styles/mixins.scss`. No UI kits,
  no Tailwind.
- UI strings live in one dictionary file, never inline in components (localization is planned).
- No placeholders, TODOs or mock data: the pipeline output is the only data source.
- Keyboard shortcuts: every shortcut is an entry in `src/lib/shortcuts/registry.ts` (the help dialog is built from it) and its handler registers with `onShortcut("<id>", …)` from `src/scripts/hotkeys.ts`; no key literals in handlers. Add or remove the entry with the handler (`tests/hotkeys-drift.test.ts` checks).
- Tests: Vitest for pipeline logic and pure functions; Playwright (`e2e/`) for the core user flows.
- Commits: Conventional Commits with scope, e.g. `feat(pipeline): …`. Commit only when asked.
- Keep the dependency list short; justify every new dependency.
