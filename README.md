# Photo Chronicle

Personal photo gallery for [photo.paulbu.com](https://photo.paulbu.com): a static Astro
site fed by a local photo pipeline. Media is produced outside the Astro build and synced
separately.

## Commands

| Command        | What it does                |
| -------------- | --------------------------- |
| `pnpm dev`     | Astro dev server            |
| `pnpm build`   | Static build to `dist/`     |
| `pnpm preview` | Preview the built site      |
| `pnpm check`   | Astro and TypeScript checks |
| `pnpm lint`    | ESLint and Stylelint        |
| `pnpm format`  | Prettier                    |
| `pnpm test`    | Vitest                      |

Copy `.env.example` to `.env` and set `CHRONICLE_CONTENT_DIR`.

## Docs

Start with [CLAUDE.md](CLAUDE.md) and [docs/architecture.md](docs/architecture.md).
Requirements: [docs/requirements.md](docs/requirements.md).
