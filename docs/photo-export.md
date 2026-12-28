# Photo export requirements (Lightroom Classic)

How to export photos and name files and folders so the pipeline can use them. For the markdown of
albums and stories see [architecture.md](architecture.md#markdown-format); for adding one step by
step see [development.md](development.md#add-an-album-or-a-story).

The exported files are the **source** for the pipeline. Visitors never get them as they are; the
pipeline re-encodes every photo into AVIF variants, and into a full-size JPEG download (quality 80, at
most the 4096 px of the export) that carries only the capture time and the credit below. That is why the export quality is higher
than a typical "web" export. Videos are covered [below](#videos).

## Export settings

| Setting | Value | Why |
|---|---|---|
| Format | JPEG, sRGB | The pipeline produces AVIF and all other sizes itself |
| **Quality** | **90** | The file is compressed a second time; quality 80 shows double-compression artefacts |
| **Size** | **Long edge 4096 px**, "Don't Enlarge" | This is the ceiling for zoom |
| Limit file size | Off | Otherwise Lightroom silently lowers quality |
| Output sharpening | Screen, Standard | The pipeline sharpens downscaled variants itself |
| Metadata | All Metadata | The info panel is built from it; the download's credit (Artist, Copyright) comes from it |
| Remove Location Info | Off | Coordinates are needed for the map and captions |
| **Remove Person Info** | **Off** (unchecked) | The face names are how the pipeline finds people ([access-control.md](access-control.md)); with it checked, a photo of a private person would look public |
| Watermark | None | |

## File and folder naming

- **File:** `YYYYMMDD-<original file name>.jpg`, e.g. `20260910-DSC00012.jpg`.
  ASCII, no spaces. The lowercased name without extension becomes the photo id and its URL
  (`/photo/20260910-dsc00012/`), so it must be unique across the whole gallery. The pipeline
  fails with a clear message on duplicates.
- **Folder = album:** `YYYYMMDD - Album title`, e.g. `20260910 - Rain in Lisbon`
  (`YYYY-MM-DD Album title` is accepted too). Photos inside may have other dates.
- **Markdown file in the folder** turns it into a public album (title, place, description,
  cover photo). Without it the photos appear only in the timeline.
- **Content root:** one folder that contains all album folders.

## Metadata fields

| Priority | Lightroom field | Used for |
|---|---|---|
| Required | Capture time | Timeline order. Camera, lens, shutter, aperture, ISO, focal length are written automatically |
| Recommended | Title, Caption | Photo title and description |
| Recommended | Keywords | Tags. To choose the cover of a tag, see [below](#the-cover-of-a-tag) |
| Recommended | GPS | Map, location line |
| Recommended | Creator (Artist) and Copyright | Copied into the download and nothing else of the metadata is: no GPS, camera, keywords or people. Set them in the Lightroom Metadata panel or an export preset; a photo without them gets a download without them |
| Optional | Alt Text | `alt` attribute (falls back to title, then caption, then a text with the date) |
| Optional | Sublocation, City, State, Country | Human-readable place instead of raw coordinates |
| Ignored | Rating, colour label, custom fields | — |

## The cover of a tag

On the Tags page a tag is shown with its newest photo. To choose another one, name the tag twice in that
photo: next to the keyword `street`, add a second keyword that says it twice, `street street`. The second
keyword is only the mark and is not published as a tag. (Typing `street, street` in Lightroom does nothing:
it keeps each keyword of a photo once and exports it once. A file in which another program wrote the keyword
twice works as well.) Of several marked photos the newest wins.

## Private photos and people

- **Keyword `private`** (any case) makes a photo private. A photo of a person who is not on the
  allowlist in `people.yaml` is private too. A face region without a name does not make a photo private.
  Name the faces in Lightroom (People view) before you export, and review the export: a person
  Lightroom did not detect leaves the photo public.
- **A folder** is private or unlisted with `visibility: private` / `unlisted` in the markdown front
  matter; all its photos follow.
- The names and the keyword `private` are never published as tags. Full rules:
  [access-control.md](access-control.md).

## Things to watch

- **Time zone.** The timeline sorts by local capture time. If the camera clock was not
  adjusted on a trip, fix the capture time in Lightroom before exporting.
- **Privacy.** Coordinates are published as they are. Remove them in Lightroom for photos
  taken at home, or use the per-photo / per-album "hide location" option once it exists.
- **Not supported yet:** panoramas wider than 4096 px (see the roadmap in
  [architecture.md](architecture.md#10-status-and-roadmap)).

## Videos

A video is content on par with a photo: it has a poster frame, a place in the timeline, an album or a
story, and the same privacy rules. The pipeline makes one 1080p H.264/AAC MP4 of it (at most 30 frames
a second, no metadata at all), a poster with the photo variants, and a 3 by 3 sprite of nine frames
for hover scrubbing. It needs `ffmpeg` and `ffprobe` (see the [prerequisites](guide.md#prerequisites)).

**Export from Lightroom as "Original".** Do not export H.264: Lightroom then drops the GPS and writes
the export time as the capture time, and it adds a second re-encoding. "Original" copies the camera
file, so the pipeline re-encodes once (for example 4K HEVC to 1080p H.264). Name it like a photo:
`YYYYMMDD-<original file name>.mp4` (`.mov` and `.m4v` work too). The file name without the date
prefix is how the video is found in the catalogue.

**The exported file carries none of Lightroom's metadata.** Lightroom Classic writes no keywords,
title, caption or IPTC into a video, whatever the export settings (and "Save Metadata to File" is
disabled for video). The pipeline reads them from the Lightroom catalogue instead:

1. Set `CHRONICLE_LIGHTROOM_CATALOGS` in the local `.env` to the folder that holds your catalogue
   folders. A top-level folder named `cat<YYYY>[-<YY|YYYY>][suffix]` (`cat2026`, `cat2007-14`,
   `cat2017usa`) covers that year or range; the newest `*.lrcat` directly in it is the current one.
   An optional `catalogs.yaml` in the content root names a catalogue for a year explicitly.
2. Tag the video in Lightroom as you would a photo: title, caption, keywords, GPS. Lightroom does not
   recognise faces in video, so **tag the people in a video by hand as keywords** (`People|Name` or the
   name). A forgotten keyword is an accepted risk ([video-plan.md](video-plan.md)).
3. **Close Lightroom before you run the pipeline.** The catalogue is opened read-only and is never
   written, but what you typed a moment ago may still sit in Lightroom's write-ahead log. With Lightroom
   open the catalogue can be unavailable; the pipeline then uses the values of the last run for videos it
   already knew, and holds the others back (below). The run says so and asks you to close Lightroom.

The catalogue values are kept in the pipeline cache (`.chronicle/cache.json`), never written into the
content root, so a run without the catalogue still works for videos it has seen.

**Held back as private.** A video the pipeline cannot vouch for is private with the reason
`needs-review`, and the summary lists it: it is not in any catalogue (the name or the capture time does
not match), it matches in two, the catalogue root is not set and nothing is cached, or the catalogue
cannot be read. Tag it in Lightroom (or fix the name) and run again; nothing is encoded twice.

**Capture time.** The file has only a UTC instant (QuickTime `CreateDate`), no offset. With the
catalogue the wall time is Lightroom's capture time and the offset is the difference to the file's
instant; without it the offset of the nearest photo in the same folder is used, else Europe/Berlin
(with a warning). Zero dates, dates before 1990 and in the future are ignored.

**Live Photos.** A `.mov` with the same name as an image in the same folder is the companion clip of a
Live Photo and is skipped (the run prints an info line). Rename a real video that has such a name.

**Things to watch.** An HDR source (PQ or HLG) is tone mapped to SDR; that needs an ffmpeg with the
`zscale` and `tonemap` filters (`brew install ffmpeg-full`), otherwise that video fails with the way to
fix it, or export SDR from Lightroom. A file without a video stream fails on its own and does not stop
the other items. Encoding is one video at a time and takes a few seconds per short clip; a new
ffmpeg version, a changed recipe or preset renames and re-encodes every video once.
