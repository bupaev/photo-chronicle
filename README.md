<p align="center">
  <img src="docs/media/hero.webp" width="1280" alt="Photo Chronicle: the timeline on a desktop in the dark theme and the albums on a phone in the light theme">
</p>

**Photo Chronicle is a photo gallery with practically no backend. The folder of photos is the database.**

Everything the site shows is already stored next to the pictures, in formats that will outlive any app:

- **The photos** carry their own titles, captions, tags, places, dates and camera data in EXIF and XMP.
- **The folders** group them. A name like `20260910 - Rain in Lisbon` already holds a date and a title.
- **A Markdown file** in a folder turns it into an album or a story, and holds its text.

There is no database to run, back up or migrate, and no admin panel to keep in sync with the archive. Edit a
caption in Lightroom, rename a folder or write a few lines of text, and the next build picks it up. Copy the folder, and you
have copied everything.

A local pipeline reads that folder and builds a fast static website from it. It is designed for about 10,000 photos on
ordinary shared hosting, and it keeps private photos out of the public site.

| 18 KB | ~1 second | 1,711 tests | 0 private photos |
|:---:|:---:|:---:|:---:|
| JavaScript the timeline loads at start, gzip | to build 210 pages, because media stays outside the build | 1,289 unit and 422 in Chromium, WebKit and touch browsers | in the public build: a scanner reads the finished files and stops the deploy if it finds one |

[Look around](#look-around) · [How it works](#how-it-works) · [Privacy](#privacy) · [Quality](#quality) · [Working with AI](#working-with-ai) · [Try it](#try-it)

## Look around

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/media/photo-dark.webp">
        <img src="docs/media/photo-light.webp" alt="A photo page with the info panel open: date, album, tags, place, camera and exposure">
      </picture>
      <br><b>Photo.</b> Zoom, swipe, a filmstrip, and the camera data. Previous and next stay inside the album, tag or search you came from.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/story-dark.webp" alt="A story page with a full-width cover photo of the Budapest parliament at dusk">
      <br><b>Story.</b> Text and photos from one Markdown file, written in any editor.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/media/palette-dark.webp" alt="The search palette with results grouped into photos, stories, places and tags">
      <br><b>Search.</b> One palette for photos, albums, places, cameras and settings. It runs in the browser on one static file.
    </td>
    <td valign="top">
      <img src="docs/media/map-dark.webp" alt="A map of Europe with photo markers grouped in Berlin and Budapest">
      <br><b>Map.</b> Leaflet with my own marker clustering, tested with 10,000 photos.
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="300">
      <img src="docs/media/pinch.webp" width="280" alt="Animation: two fingers pinch the timeline on a phone and the photos change size under them">
    </td>
    <td valign="top">
      <h3>Details that took the most care</h3>
      <p><b>Pinch to change the grid.</b> The photo between your fingers stays between them, within a pixel, while the rows around it are laid out again.</p>
      <p><b>From thumbnail to photo.</b> A thumbnail grows into the full photo through native view transitions. There is no client-side router.</p>
      <p><b>Video in the grid.</b> Move the pointer across a clip to scrub through it. The player loads nothing until you press Play.</p>
      <p><b>Downloads.</b> A whole album is zipped in the browser as a stream, by a ZIP64 writer with no dependencies.</p>
      <p><b>Keyboard.</b> Every shortcut comes from one registry, which also builds the help dialog and the ARIA labels.</p>
    </td>
  </tr>
</table>

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/architecture-dark.svg">
  <img src="docs/media/architecture-light.svg" alt="Lightroom exports and Markdown go through a local pipeline into one JSON index. Astro builds a public site and a full site behind a sign-in from that index.">
</picture>

| Decision | Why |
|---|---|
| **Static HTML from [Astro](https://astro.build), plain TypeScript in the browser** | Most of the client code is gestures, zoom, map and video. A framework would not make it shorter, and reading should not wait for JavaScript. |
| **Media lives outside the build** | Names contain a content hash, so files are cached for a year and never encoded twice. A rebuild stays fast as the archive grows. |
| **One generated index, checked by Zod** | It is a cache of what the folder says and can be rebuilt from it at any time. The pipeline and the site share only its schema and the list of image sizes. Lint rules keep them from importing anything else from each other. |
| **Native elements** | `<dialog>`, `popover` and radio buttons replaced a beta component library that cost 40 KB on every page. |
| **No CDN and no third-party scripts** | The site has to work in Russia too. Map tiles are the only external request, and only on the map page. |

The reasoning, the rejected options and the module map are in [docs/architecture.md](docs/architecture.md).

## Privacy

A gallery with friends and family in it needs more than a hidden link. A photo is public only if nothing
says otherwise: a `private` keyword, a private album, or a person who has not agreed to be shown.

1. **One filter.** Every page reads the index through one audience filter. A test fails if any code goes around it.
2. **Two builds.** The public site is built without the private photos. The full site sits behind a
   [small PHP gate](docs/access-control.md) with accounts and share links that expire.
3. **A leak check.** It trusts neither of the above. It searches the finished files for private ids, people's
   names in several spellings and encodings, secret links, and leftover GPS or camera metadata in the images.
   The deploy stops if it finds anything.

The [threat model and accepted risks](docs/access-control.md#threat-model) are written down, along with what
each review found and what was done about it.

## Quality

- **Tests that need no private data.** A generator makes about 90 photos and several clips with full metadata.
  The browser tests run on those and fail on any request to another host.
- **Architecture held by tools.** ESLint enforces the layer boundaries. Drift tests compare values that have to
  exist twice, such as layout numbers in TypeScript and SCSS. A dead-code check covers exports and interface texts.
- **Documentation that cannot go stale quietly.** A test fails when a document names a file, command or heading that
  no longer exists.
- **Accessibility.** Browsing, search, the photo page and the settings work from the keyboard, focus returns to where it was, and reduced motion is respected.

<details>
<summary><b>What each page loads</b></summary>

<br>

Gzip, measured on the public build of version 1.0.0. The images are extra.

| Page | JavaScript | CSS |
|---|---:|---:|
| Albums | 9.7 KB | 8.7 KB |
| Timeline | 18 KB | 8.7 KB |
| Search | 23 KB | 8.7 KB |
| Photo | 24 KB | 9.7 KB |
| Map, with Leaflet | 58 KB | 15.8 KB |

A photo is encoded as AVIF at up to five widths from 400 to 4096 px. A typical thumbnail is 12 KB at 400 px and 37 KB at 800 px.

</details>

## Working with AI

I built this project with AI agents, and that was part of the goal: to find out how far they can go when the
engineering around them is strict. Models wrote nearly all of the code. Each commit names the model that worked on it.

**My part** was the product: the requirements and [wireframes](docs/wireframes/), the visual design, the
trade-offs, and testing on real phones. I decided what was good enough and what had to be done again.

**The agents' part** had roles, much like a team:

| Role | Who | What it did |
|---|---|---|
| Architect | Claude Opus | Planned the work, split it into tasks, reviewed the results |
| Developer | mostly Claude Sonnet | Wrote code and tests from those plans |
| Outside reviewers | GPT in Codex, Gemini in Antigravity | Reviewed the architecture independently of each other, and tried to break the login gate and the deployment |

Three habits made it work:

- **Rules a machine can check.** An agent forgets a guideline but cannot get past a failing test. So the conventions in
  [CLAUDE.md](CLAUDE.md) are backed by lint rules, drift tests and the leak check wherever possible.
- **Independent opinions before big decisions.** Three models got the same questions about the frontend. They agreed on
  three out of four, and [the comparison](docs/reviews/2026-11-19-frontend-architecture-review.md) became the plan that
  removed the component library.
- **Measure, then believe.** Sizes, timings and gesture accuracy were measured on the built site. One reviewer's claim
  about bundle size stayed marked "not verified" until someone looked at the chunks.

## Try it

You need Node.js 22.23+, 24 or 26+, pnpm 10 and ffmpeg. No photos are required: the demo generates numbered
colour cards with full metadata, a few videos, albums and stories.

```bash
pnpm install
pnpm demo
```

The first start takes about half a minute, then the site is at http://localhost:4321.

To use your own photos, publish them and share private ones, follow the [owner's guide](docs/guide.md).

## Documentation

| Document | What is inside |
|---|---|
| [Owner's guide](docs/guide.md) | Setup, publishing, sharing, every command |
| [Architecture](docs/architecture.md) | Data flow, layers, runtime, pipeline, decisions |
| [UI specification](docs/ui-spec.md) | How every screen and control behaves |
| [Access control](docs/access-control.md) | Threat model, the login gate, share links, the leak check |
| [Development](docs/development.md) | How to add a page, a preference, a shortcut, a media type |
| [Publishing](docs/publishing.md) | Deployment, caching, rollback |
| [Photo export](docs/photo-export.md) | Lightroom settings and metadata |
| [Original brief](docs/requirements.md) | Where the project started |

**Built with** Astro, TypeScript, SCSS, Leaflet, sharp, ExifTool, ffmpeg, Zod, PHP, Vitest and Playwright.

## License

The code is under the [MIT license](LICENSE). The photographs, including those in the screenshots, are
© Paul Buramensky, all rights reserved.
