# Photo Chronicle

Personal photo gallery for [photo.paulbu.com](https://photo.paulbu.com): a static Astro
site fed by a local photo pipeline. Media is produced outside the Astro build and synced
separately.

## Commands

| Command         | What it does                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`      | Astro dev server                                                                                                                                          |
| `pnpm build`    | Static build to `dist/`                                                                                                                                   |
| `pnpm preview`  | Preview the built site                                                                                                                                    |
| `pnpm check`    | Astro and TypeScript checks, then `pnpm check:dead`                                                                                                       |
| `pnpm lint`     | ESLint and Stylelint                                                                                                                                      |
| `pnpm format`   | Prettier                                                                                                                                                  |
| `pnpm test`     | Vitest                                                                                                                                                    |
| `pnpm test:e2e` | Playwright end-to-end tests (builds and serves the site on port 4400; `pnpm test:e2e:ui` for UI mode; first run: `pnpm exec playwright install chromium`) |

Copy `.env.example` to `.env` and set `CHRONICLE_CONTENT_DIR`.

Album and story markdown for the development photo set is versioned in
`pipeline/fixtures/test-content/` (folder names mirror the content root); copy the files into
the matching folders of the content root by hand, the JPEGs are not part of the repo.

## Docs

Start with [CLAUDE.md](CLAUDE.md) and [docs/architecture.md](docs/architecture.md).
Requirements: [docs/requirements.md](docs/requirements.md).
