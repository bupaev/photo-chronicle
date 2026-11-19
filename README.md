# Photo Chronicle

Personal photo gallery for [photos.paulbu.com](https://photos.paulbu.com): a static
[Astro](https://astro.build) site fed by a local photo pipeline. Photos are exported from Lightroom,
processed locally into AVIF and JPEG variants plus a JSON index, and the site is built from that index.
Media is produced outside the Astro build and synced to the server separately.

## Prerequisites

- Node.js 22.23.4 or newer on the 22 line, 24, or 26 and later (`engines` in `package.json`; `.nvmrc`
  names the oldest). The floor is the locked Astro (`>=22.23.4`); Vitest excludes 23 and 25, and
  the pipeline and the tooling run `.ts` files directly, which needs 22.18+. Developed on 26.
- pnpm 10 (`packageManager` pins 10.12.1 for Corepack). `.npmrc` sets `engine-strict`, so
  `pnpm install` refuses an unsupported Node.
- ExifTool is vendored (`exiftool-vendored`); it needs Perl, which macOS and most Linux systems have.
- `ffmpeg` and `ffprobe` with `libx264` and `aac`, only when the content root has videos
  (`brew install ffmpeg`; HDR sources also need the `zscale` filter, `brew install ffmpeg-full`).
  Videos take their keywords and caption from the Lightroom catalogue: set `CHRONICLE_LIGHTROOM_CATALOGS`
  ([docs/photo-export.md](docs/photo-export.md#videos)).
- A content root: a folder outside this repository with album folders of exported JPEGs and markdown (see
  [docs/photo-export.md](docs/photo-export.md)).

## Quick start

```
pnpm install
cp .env.example .env        # local work only: set CHRONICLE_CONTENT_DIR to your content root
pnpm pipeline               # photos -> .chronicle/ (incremental; the first run encodes everything)
pnpm dev                    # http://localhost:4321, media served at /media
```

`pnpm build` writes the static site to `dist/` (without media); `pnpm preview:local` builds and links the
media folder so a production build can be checked locally. Private photos are shown to signed-in
visitors by a small PHP login gate in front of a second, full build (`pnpm build:full`):
[docs/access-control.md](docs/access-control.md), [docs/publishing.md](docs/publishing.md#the-login-gate).

Settings live in two files. `.env` is for work on this computer: the content root and the output
folder. `.env.production` is for the live site: its address, the gate's secret, FTP and, while it is
tested, `CHRONICLE_NOINDEX=1`. Only `pnpm run deploy`, `pnpm gate:config` and the share and leak tools
read it ([.env.production.example](.env.production.example)).

## Workflow: publish and share photos

Do these steps on your computer. The site gets all its data from the content root.

### Publish an album

1. Export the photos from Lightroom with the settings in [docs/photo-export.md](docs/photo-export.md).
2. Put the photos in a new album folder in the content root.
3. Write `album.md` in the album folder: the title, the date, the place and the visibility.
4. Set the visibility:
   - `public`: all visitors see the album.
   - `unlisted`: only the people who have its secret link see it.
   - `private`: only signed-in people see it.
   - To make one photo private, add the keyword `private` to it in Lightroom.
5. Make sure that `people.yaml` in the content root lists each named person. A person with
   `public: false`, or a person who is not in the list, makes all photos with that person private.
6. Run `pnpm pipeline`. Read the summary: make sure the number of public and private photos is correct.
7. Run `pnpm dev` and examine the site at http://localhost:4321. To see the private photos as a
   signed-in visitor, run `pnpm gate:dev` (http://127.0.0.1:4403).
8. Commit your code changes. The deploy does not start when the code has changes that are not committed.
9. Run `pnpm run deploy`. It builds the site, examines it for private data, and uploads only the
   changed files.
10. Open https://photos.paulbu.com and examine the album.

To make a photo or an album private later, change the keyword or the visibility, then do steps 6 to 10.
The deploy removes the public copies first.

### Share photos

| Who sees the photos | What to do |
|---|---|
| All visitors (public) | Send the page link. |
| People with the link (unlisted) | Open the album, click the copy-link button, and send the link. |
| People with an account (private) | Send the page link. The person signs in at `/login/`. |
| A person without an account (private) | Make a share link (below). |

To give an account to a person:

1. Run `pnpm users add <login>`. Type the password two times (12 characters or more).
2. Run `pnpm run deploy`.
3. Send the login and the password to the person through a safe channel.

To make a share link for a private album, story or photo:

1. Run `pnpm share list` to see the current links.
2. Run `pnpm share add album <album-id> --days 14 --note "for Anna"`. The default is 14 days.
   The maximum is 90 days.
3. Run `pnpm run deploy`.
4. Send the link that `pnpm share add` shows.

To stop a share link before its end date, run `pnpm share revoke <id>`, then `pnpm run deploy`.
To make the time longer, run `pnpm share extend <id> --days <n>`, then `pnpm run deploy`.

**CAUTION:** Each person who gets a share link can send it to other persons. The link opens the
photos for all persons until it stops. Do not share photos that must stay secret.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Astro dev server (serves `.chronicle/media` at `/media`) |
| `pnpm pipeline` | Process the content root into `.chronicle/` (`--force`, `--verbose`, `--concurrency N`) |
| `pnpm pipeline:test-metadata` | Owner's local fixtures: write test metadata into the development photos |
| `pnpm build` | Static build to `dist/` |
| `pnpm build:full` | The full build (private and unlisted photos, `noindex`) to `dist-full/`, for the login gate only |
| `pnpm preview` | Preview the built site |
| `pnpm preview:local` | Build with media linked into `dist/`, then preview |
| `pnpm check` | Astro and TypeScript checks, then `pnpm check:dead` |
| `pnpm check:dead` | Unused exports and dictionary keys |
| `pnpm lint` | ESLint (with import boundaries) and Stylelint |
| `pnpm format` | Prettier |
| `pnpm test` | Vitest: unit and drift tests, and the PHP tests of the login gate |
| `pnpm test:php` | Only the PHP tests of the login gate (`php` 8.1 or newer) |
| `pnpm users [--dev] add\|remove\|list\|revoke <login>` | The login gate's users (`.chronicle-private/users.json`; `--dev`: the local gate's own store) |
| `pnpm secret:new` | Print a random key for `CHRONICLE_SECRET` (`--hex`: for the session secret) |
| `pnpm publish:plan` | Lists to upload, to delete now (privacy) and to delete later; `--record`, `--rollback <manifest>` |
| `pnpm share [--dev] add\|list\|extend\|revoke\|prune ...` | Share links for people without an account (`.chronicle-private/shares.json`) |
| `pnpm build:shares [--dev]` | Rebuild every active share from the current index |
| `pnpm check:leaks` | Scan `dist/` and the share builds for anything private (run after `pnpm build`) |
| `pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--keep-later] [--force-login] [--check]` | Build and publish over FTPS with lftp (alias `pnpm ship`; needs `.env.production`; only committed code; password from the macOS Keychain; one FTP session and login, no retries, `CHRONICLE_FTP_PARALLEL` 1 to 4 (default 3); `--force-login` after a refused login, `--check` runs `check:live` afterwards; [docs/publishing.md](docs/publishing.md#deploying-with-pnpm-deploy)) |
| `pnpm check:live` | A polite check of the live site: at most seven requests (a video range probe when there is a public video), one second apart; prints a PASS/FAIL table ([docs/publishing.md](docs/publishing.md#the-live-check)) |
| `pnpm gate:config` | Write the gate's `config.php` and `gate.php` from `.env.production` |
| `pnpm gate:dev` | The site with its login gate on this machine (`php -S`, port 4403) |
| `pnpm test:e2e` | Playwright end-to-end tests (Chromium, touch) against generated synthetic content (first run: `pnpm exec playwright install chromium`) |
| `pnpm test:e2e:webkit` | WebKit smoke run of the dialog, focus, preference, bfcache and zoom specs (`pnpm exec playwright install webkit`) |
| `pnpm test:e2e:webkit-gate` | The login gate's specs in WebKit, best effort (the Secure cookie on http fails some) |
| `pnpm test:e2e:ui` | The same in Playwright's UI mode |

## Documentation

| Document | Covers |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Entry point for coding agents: commands, layer rules, conventions, commit rules |
| [docs/architecture.md](docs/architecture.md) | The system: constraints, data flow, layers, module map, runtime mechanisms, pipeline, testing, decisions, roadmap |
| [docs/development.md](docs/development.md) | How-tos: add a page, preference, shortcut, overlay, icon, variant size, media kind; run the pipeline and tests |
| [docs/ui-spec.md](docs/ui-spec.md) | The UI contract |
| [docs/publishing.md](docs/publishing.md) | Publishing to the static host: what is immutable, upload order, cache headers, rollback, limits, privacy checklist |
| [docs/photo-export.md](docs/photo-export.md) | Lightroom export settings, file and folder naming, metadata |
| [docs/requirements.md](docs/requirements.md) | The original product brief (historical) |
| [docs/wireframes/](docs/wireframes/) | Wireframes (PNG) |
