# Access control

Who may see which photo, how the build keeps everything else out of the public site, and how that
is checked. This is **phase 1** of three; the phases that follow are at the end.

The owner exports private photos (of private people) into the same folder as everything else.
A single leak of a name, a private photo's id or a private media file into the public site is a
real harm, so the design is deliberately simple and every part of it can be checked: one rule per
photo, one filter, separate folders for the files, and a scan of what was built.

- [Threat model](#threat-model)
- [The rules](#the-rules)
- [The people registry](#the-people-registry)
- [Media separation](#media-separation)
- [The audience filter](#the-audience-filter)
- [Unlisted sections](#unlisted-sections)
- [The leak check](#the-leak-check)
- [The secret and its rotation](#the-secret-and-its-rotation)
- [Previewing everything locally](#previewing-everything-locally)
- [Phases](#phases)

## Threat model

**Protected:** private photos, the people in them, and the unlisted albums and stories, against
anyone who only has the public site: visitors, crawlers, someone who guesses ids or URLs, someone
who reads the page source, the JSON data files, the sitemap or the media folder. In this phase the
public site simply contains nothing private. Not the pages, not the search or map data, not the
tags, not the media files.

**Not protected in phase 1:**

- **Unlisted is secret-URL security.** `/u/<slug>/` is 22 characters of an HMAC (132 bits): it
  cannot be guessed, but anyone who has the link can open it, and can pass it on. It is not listed
  or indexed (`noindex`, `robots.txt`, no sitemap, `no-referrer`), but there is no login and no
  expiry. Revoking one link means changing the album's `visibility`; revoking all means rotating the
  secret.
- **Face recognition has limits.** A person Lightroom did not recognise, or a face it found but
  that has no name, leaves the photo public (by the owner's decision, unnamed faces do not affect
  visibility). The owner must review photos before exporting; the keyword
  `private` is the manual override.
- **Text the owner writes.** A name in a caption, title, alt text or an album description is
  published as written. The leak check finds names it knows (below), but it cannot find a name it
  has not been told.
- **The owner's machine and the content root** are outside this system, and so is whoever has the
  FTP password. The index and the cache (`.chronicle/`) contain names and private paths: they are
  local build data and are never uploaded.
- **Metadata of public photos** is published as is (see photo-export.md on location).

## The rules

The pipeline decides, per photo, one `visibility` (`public`, `unlisted`, `private`) with the
reasons in `visibilityReasons`. The strictest of these wins (private, then unlisted, then public):

| Source | Result | Reason |
|---|---|---|
| Lightroom keyword `private` (any case) | private | `keyword` |
| A recognised person who is not on the allowlist | private | `person:<id>` |
| The photo's folder has `visibility: private` | private | `album:<id>` / `story:<id>` |
| The photo's folder has `visibility: unlisted` | unlisted | `album:<id>` / `story:<id>` |
| Nothing of the above | public | |

A face region **without a name** does not affect visibility: only named people do. Such regions
are kept in the index (for the future People section) and nothing else.

`visibility: public | unlisted | private` is a key of the front matter of an album or story
(default `public`). A wrong value, or a misspelt key such as `visbility`, is an error, not a
silent public.

**People** are read from Lightroom's face recognition: `XMP-iptcExt:PersonInImage` and the names of
`XMP-mwg-rs` face regions. Lightroom also writes the names as ordinary keywords; the pipeline takes
every person name (matched ignoring case and Unicode form) and the keyword `private` out of `tags`,
so a name never becomes a tag. In Lightroom's export keep **"Remove Person Info" unchecked** (see
photo-export.md).

The pipeline never modifies the source JPEGs. Visibility, people and face regions (normalised
rectangles, for a future people feature) go into the index only.

## The people registry

`people.yaml` in the content root, optional (a missing file is an empty registry: **initially every
photo of any person is private**). The format, with fictitious names, is in
[people.example.yaml](people.example.yaml). `public: true` is the allowlist. Names found in photos
that the file does not list are still recorded (id from the name) and treated as not allowed; the
end of `pnpm pipeline` lists them, so you can add them. The names are printed to the console only,
never written anywhere outside `.chronicle/`.

## Media separation

A private photo's files must never be in a folder that gets published. The index paths say where a
photo's media is:

| Visibility | Path in the index | On disk (`.chronicle/`) |
|---|---|---|
| public | `<year>/<id>.w<edge>.<hash8>.<ext>` | `media/<year>/…` |
| unlisted | `u/<slug>/<year>/…` | `media/u/<slug>/<year>/…` |
| private | `private/<year>/…` | `media-private/<year>/…` (a separate root) |

`media-private/` is **never uploaded** ([publishing.md](publishing.md)). When a photo's visibility
changes (a keyword, the registry, the album's front matter) the pipeline moves its files by rename,
without re-encoding, and prunes each root on its own. The index schema rejects a photo whose paths
do not match its visibility.

## The audience filter

`src/lib/audience.ts` is the one place that decides what a visitor may see, and
`src/lib/build/chronicle.ts` is the only reader of the index. Everything else (pages, data
endpoints, the sitemap, covers, `og:image`, neighbours, counts) gets its data from
`getPhotos()`, `getAlbums()`, `getStories()` and `getUnlistedSections()`, which return what the filter
left:

- private and unlisted photos are not in the timeline, search, map, palette, lists or the sitemap;
- a public album keeps only its public photos (the cover falls back to the first of them; an album
  with none is omitted, with a warning);
- a public story drops the cells of non-public photos (the pipeline warns and lists them);
- people, faces and `visibilityReasons` are removed from the objects the filter returns.

**A page must never filter on its own** and must not read `visibility`, `people` or `faces`: a
second policy would be an unreviewed one. `tests/audience-choke-point.test.ts` fails when something
other than `chronicle.ts` reads the content collection or when a page, component, layout or browser
script touches those fields.

## Unlisted sections

Each unlisted album or story is a self-contained section: the album or story at `/u/<slug>/`, its
photos at `/u/<slug>/photo/<id>/`, the media from `media/u/<slug>/`. Previous, next, the filmstrip
and Back stay inside it, and only its unlisted photos are in it (a private one is left out). The pages
carry `noindex, nofollow` and a `no-referrer` policy, no canonical URL, and no links to the public
timeline or map; "copy link" copies the secret URL. `robots.txt` disallows `/u/`; the sitemap skips
it; the host should add an `X-Robots-Tag` ([publishing.md](publishing.md#unlisted-sections-and-private-media)).

`unlistedSlug = base64url(HMAC-SHA256(CHRONICLE_SECRET, "unlisted:" + albumOrStoryId))`, the first
22 characters, computed by the pipeline.

## The leak check

`pnpm check:leaks` (`scripts/check-leaks.ts`) is the main safeguard. It does not trust the filter;
it scans what the build produced. Run it after `pnpm build`; the end-to-end preparation and CI do.
It reads every HTML, JSON, XML, JS, CSS and text file of `dist/` and fails, with a report, on:

- the id or the `hash8` of a non-public photo (an unlisted photo's inside its own section is fine);
- a person's name or id from the index or `people.yaml`, in any case, in NFC or NFD, transliterated,
  as a slug, percent-encoded or escaped in JSON or HTML;
- `media-private` or `private/<year>/` paths, the keys `faces` and `visibilityReasons`;
- an unlisted slug anywhere outside its own `/u/<slug>/` pages;
- in the public media folder (and `dist/media` if it is a real folder), any file that does not
  belong to a public or an unlisted photo.

Names, ids and slugs are masked in the report (`--verbose` shows them). The one exception to the
name scan is the exact strings of the site's own dictionary (`src/i18n/en.ts`): the owner's name in the
site description is published on purpose. `tests/check-leaks.test.ts` plants each kind of leak and
proves it is caught.

## The secret and its rotation

`CHRONICLE_SECRET` in `.env` ([.env.example](../.env.example)). It is required as soon as a folder is
unlisted; the pipeline fails with a clear message otherwise and never prints it. Rotating it changes
every slug: **all unlisted links stop working** (the new pages are under new addresses; the old
files are pruned). That is the way to revoke all of them. Do not commit it.

## Previewing everything locally

`CHRONICLE_AUDIENCE=full pnpm dev` makes the dev server show private photos too, with a red
**PRIVATE PREVIEW** bar on every page, so you can check them. It is guarded three ways: the Astro
integration refuses any value other than `public` in `astro build`, the data module throws outside
`astro dev`, and `pnpm check:leaks` would catch the result. A full build is the job of phase 2.
In this mode the thumbnails of the lists that the browser builds by itself are found by a dev-only
lookup in all media roots.

## Phases

1. **This phase:** the public site contains nothing private; unlisted works without a server.
2. **A PHP gate with login:** a logged-in owner (or a family member) sees the merged site at the same
   URLs: the private photos are added behind the gate, with the data of a full audience and
   `media-private/` served by the gate.
3. **Signed share links:** a private photo or album shared by a signed link, by default for 14 days and
   revocable. There are no perpetual links for private content.
