# Publishing

How a new state of the site gets onto the static host without a visitor, or a browser that still
holds the previous state, meeting a half-published one. There is no deployment automation yet
(see the roadmap in [architecture.md](architecture.md#10-status-and-roadmap)); this is the
procedure a person follows, written for a shared host that takes FTP or rsync, with `dist/` and
`media/` uploaded separately. Nothing here has been run against the live host: the commands and the
`.htaccess` are starting points to try, and are marked where that matters.

- [What is immutable and what is not](#what-is-immutable-and-what-is-not)
- [The upload order](#the-upload-order)
- [Deleting: last, and late](#deleting-last-and-late)
- [Cache headers](#cache-headers)
- [Rollback](#rollback)
- [Unlisted sections and private media](#unlisted-sections-and-private-media)
- [Inode budget](#inode-budget)
- [Recovery assumptions of the pipeline](#recovery-assumptions-of-the-pipeline)
- [Before publishing: the checklist](#before-publishing-the-checklist)

## What is immutable and what is not

| Class | Where | Changes at the same URL? |
|---|---|---|
| Media | `media/<year>/<id>.w<edge>.<hash8>.<ext>` | **Never.** `hash8` comes from the bytes of the source and the encoding settings, so a name always means the same bytes. A changed photo or setting gets new names. |
| Build assets | `_astro/*` (JS, CSS, fonts) | **Never.** Astro puts a content hash in every file name. |
| Pages | `index.html`, `photo/<id>/index.html`, `album/…`, `story/…`, `albums/`, `stories/`, `search/`, `map/` | **Yes.** The same URL shows new content after a rebuild. |
| Data | `data/*.json`: `search`, `map`, `palette`, `timeline/<year>`, `context/album/<id>`, `context/story/<id>` | **Yes**, and they are *not* versioned: a change of their format reuses the URL. |
| Site files | `sitemap-index.xml`, `sitemap-0.xml`, `favicon.svg` | Yes. |

What follows from this: an immutable file can be uploaded at any time and never conflicts with what
is live; a mutable file is the moment of switching. Every rule below is about doing the
immutable uploads first, the mutable ones in an order that never links to something absent, and
the deletions last.

## The upload order

For an ordinary content change (new photos, edited text, a new album):

1. **New media.** Everything in `.chronicle/media/` the server does not have yet. Nothing refers to
   these files yet, so nothing can break. Add only; do not delete.
2. **New build assets.** The files of `dist/_astro/` the server does not have. The old pages still
   use their own, older names, which stay.
3. **Detail pages.** `dist/photo/`, `dist/album/`, `dist/story/`: the pages that are linked *to*.
4. **Data.** `dist/data/**`.
5. **Index pages.** `dist/index.html`, `dist/albums/`, `dist/stories/`, `dist/search/`,
   `dist/map/`, then the sitemap. These link to the detail pages, which are already there.

With this order a visitor on the old state keeps a working site (the old media and assets are
untouched), one who arrives in the middle sees either the old or the new state of each page, and no
page links to a photo page, an image or a script that does not exist yet.

**A change of a wire format is different.** The decoders in the browser (`src/lib/grid/tuples.ts`
and the records built on it) require exact lengths and the URLs carry no version. Between uploading
new `data/*.json` and a browser having the matching script, an old cached page with old script
would read the new format: it now shows the error states ("could not load", a Retry button)
instead of nothing or a wrong list, but it is still an error until the visitor reloads. Make such a
change in a quiet moment, do steps 2 to 5 in one short pass, and give HTML a short cache time (below)
so the window is minutes. If this ever has to be avoided altogether, the endpoints can get a version
in their path (a constant shared by the encoder and the decoder, `data/v2/…`) so that incompatible
changes use new URLs; it needs the routes under `src/pages/data/` to take a parameter, which is why
it is not done now.

## Deleting: last, and late

`pnpm pipeline` prunes the local `.chronicle/media/`: a file the new index does not reference is
deleted (a photo that was removed, or every file of a photo that was re-encoded under a new
`hash8`). **Do not copy that deletion to the server at once.** The previous deployment's pages and
data, cached by browsers and still open in tabs, name the old files; deleting them breaks those
pages, and breaks a rollback (below).

- **Rule:** delete a server file only when it is referenced by neither the index you are publishing
  now nor the index of the previous publication, and not earlier than seven days after it stopped
  being referenced by the live one. That covers a browser that revalidates its HTML only after a
  few days, a tab left open over a weekend, and one rollback.
- Keep a copy of each published `index.json` (a dated file outside the repository is enough) and
  of each published `dist/`; both are needed for the rule and for rollback.
- The referenced files of an index:

  ```
  jq -r '.photos[] | (.variants.avif[].path, .variants.jpeg.path)' index.json | sort
  ```

  The server's own list (`find media -type f`, or `lftp`/`rsync --list-only`) minus the union of the
  last two such lists is the deletable set. Review it before deleting; a mistake here is the one
  step that cannot be undone from the repository.
- Old `_astro/*` files follow the same rule (the ones no retained `dist/` references).
- A bulk change of encoding settings (a new size, a new quality) renames every media file: for the
  retention period the server holds the old *and* the new set (see the inode budget).

## Cache headers

Three classes, three policies:

| Class | `Cache-Control` | Why |
|---|---|---|
| `media/**`, `_astro/**` | `public, max-age=31536000, immutable` | The name changes when the bytes do. |
| HTML pages, `data/*.json` | `no-cache` (revalidate every time; the server answers 304 when unchanged) or `max-age=300` | Same URL, new content after a publication; short or revalidated so a new state reaches visitors within minutes. |
| `sitemap*.xml`, `favicon.svg` | `max-age=3600` | Rarely change; not critical. |

Also compress text (`html`, `json`, `css`, `js`, `svg`, `xml`); do not compress `avif`, `jpg`,
`woff2`.

**Untested against the live host.** An example for Apache or LiteSpeed (`mod_headers`,
`mod_deflate`), kept as small files per folder so that no `<If>`/`<LocationMatch>` support is
needed. `media/.htaccess` and `_astro/.htaccess`:

```apache
<IfModule mod_headers.c>
  Header set Cache-Control "public, max-age=31536000, immutable"
</IfModule>
```

The site root `.htaccess`:

```apache
<IfModule mod_headers.c>
  <FilesMatch "\.(html|json)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  <FilesMatch "\.(xml|svg)$">
    Header set Cache-Control "max-age=3600"
  </FilesMatch>
</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml application/xml
</IfModule>
DirectoryIndex index.html
```

(`photo/<id>/` is a directory with an `index.html`, so `DirectoryIndex` and a host that serves it
without a redirect loop are what the URLs rely on.) After the first upload check the headers of one
file per class with `curl -I`.

## Rollback

A rollback is publishing the previous state again, with the same order:

1. Upload the archived previous `dist/` pages and data (steps 3 to 5 above; the previous `_astro`
   files and media are still on the server because of the retention rule).
2. Nothing in `media/` needs to be uploaded, as long as the rollback is inside the retention window.
   Check one photo page and one image.

Past the window the media of the previous state may be gone. Then the only way back is to rebuild
that state from the content it came from (`pnpm pipeline` and `pnpm build`, the media names are
reproducible for the same source bytes and settings) and publish it as a new state. This is why
the content root, not the server, is the backup.

## Unlisted sections and private media

- **Never upload `media-private/`** (`.chronicle/media-private/`): it holds the files of private photos
  and has no place on the host in this phase. Upload `.chronicle/media/` only, which includes the
  unlisted photos under `media/u/<slug>/`. Run `pnpm check:leaks` on the build first; it also lists any
  file in `media/` that does not belong there.
- The upload order does not change: `media/u/<slug>/` is new media (step 1), `dist/u/` is part of the
  detail pages (step 3).
- `public/robots.txt` disallows `/u/`. Also tell the host not to index them, in the site root `.htaccess`
  (untested against the live host, like the rest of this file):

  ```apache
  <IfModule mod_headers.c>
    <If "%{REQUEST_URI} =~ m#^/(u|media/u)/#">
      Header set X-Robots-Tag "noindex, nofollow"
    </If>
  </IfModule>
  ```
- Rotating `CHRONICLE_SECRET` renames every unlisted section: the old `u/` folders become unreferenced
  and are deleted by the usual rule (late), which is also when the old links stop working.

## Inode budget

The host allows about 200,000 inodes (files and directories) and 50 GB; the inodes bind first.

| Per photo | Inodes |
|---|---|
| Media: five AVIF sizes and one JPEG (fewer AVIF sizes for a small source) | 6 |
| The photo page: the directory `photo/<id>/` and its `index.html` | 2 |
| **Total** | **about 8** |

At 10,000 photos: about 80,000, 40% of the limit, plus a few hundred for albums, stories, data,
assets and year folders (the current build has 189 files and 134 directories in `dist/` for 116
photos, which is mostly photo pages). The retention rule can double the media part for a while: after a
re-encode of everything the server holds 60,000 old and 60,000 new media files plus 20,000 for the
pages, 140,000, still inside the limit with room for the host's own files and a second re-encode
only after the first retention window is over. A size change is a decision to take with this
number in front of you.

## Recovery assumptions of the pipeline

What `pnpm pipeline` assumes, and what that means when something is wrong
([architecture.md](architecture.md#cache-and-incrementality) has the mechanism):

- **The fast path trusts size and modification time.** A source whose size and mtime equal the
  cached ones is not read; its cached hash stands. A file changed in place without changing either
  (restored from a backup that keeps mtimes, say) is not noticed. `pnpm pipeline --force` ignores the
  cache and the fast path and re-encodes everything.
- **Presence of media is checked, integrity is not.** A variant file that exists counts as good. A
  truncated or corrupt one (a full disk, an interrupted copy) stays until it is deleted by hand, which
  makes the next run re-encode that photo, or until `--force`.
- **Deleting `cache.json` re-encodes every photo** (a photo without a cache entry is new). Deleting a
  media file re-encodes that one photo.
- **One writer.** The output folder has no lock: two pipeline runs at once, or a run while the output
  is being copied, can interleave writes of `cache.json` and `index.json`. Run one at a time, and
  upload after it finished.
- **Completed exports.** The pipeline reads the content root as it finds it. A Lightroom export
  that is still writing leaves a half-written JPEG: if it cannot be decoded the photo fails the run
  (the run exits with an error and the previous `index.json` stays); if it happens to decode, it is
  encoded as it is and re-encoded on the next run once its size and mtime change. Publish after the
  export is complete and a run reports no failures.
- **A failed run changes nothing that is published.** `index.json` is not rewritten and nothing is
  pruned, so the last good state stays.

## Before publishing: the checklist

- [ ] `pnpm pipeline`: no failures, and every warning read (unsupported files, unknown photo names
      in a story, invalid coordinates). A second run reports `0 processed`.
- [ ] `pnpm lint && pnpm check && pnpm test` pass, and `pnpm build` succeeds.
- [ ] **`pnpm check:leaks` passes** on that build, and `people.yaml` lists the people you allow. The
      pipeline's "people not in people.yaml" list is reviewed. A face without a name does not make a
      photo private, so photos with unnamed faces need your own look.
- [ ] `.chronicle/media-private/` is **not** among what you upload.
- [ ] `pnpm preview:local`: open the timeline, a photo, an album, a story, the map and a search with
      the media linked in.
- [ ] **Location privacy decided.** Coordinates are published: the photo page shows them to four
      decimals (about 11 m) and links to OpenStreetMap with the full six-decimals values in the link,
      `data/map.json` carries six decimals (about 11 cm) for every photo that has GPS, and
      story captions link to the map. There is no hide-location feature: a photo taken at home shows
      the home. Decide per export: remove the location in Lightroom (export with location
      removed, or clear GPS on the photos in question) before it reaches the content root. The site
      cannot do it afterwards, and published coordinates are already in the data files of everyone who
      loaded the map.
- [ ] Alt texts and titles of the new photos are what you want public (the descriptions, titles and
      tags are searchable and published in `data/search.json`).
- [ ] The media set is complete: the number of files in `.chronicle/media/` matches the index
      (`jq '[.photos[] | select(.visibility != "private") | (.variants.avif | length) + 1] | add' index.json`).
- [ ] The previous `dist/` and `index.json` are archived, and the deletable set (see above) is listed.
- [ ] Upload in the order above; open one new and one old page and one image from each state;
      check the headers with `curl -I`.
