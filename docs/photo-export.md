# Photo export requirements (Lightroom Classic)

How to export photos and name files and folders so the pipeline can use them. For the markdown of
albums and stories see [architecture.md](architecture.md#markdown-format); for adding one step by
step see [development.md](development.md#add-an-album-or-a-story).

The exported files are the **source** for the pipeline. Visitors never download them; the
pipeline re-encodes every photo into AVIF variants. That is why the export quality is higher
than a typical "web" export.

## Export settings

| Setting | Value | Why |
|---|---|---|
| Format | JPEG, sRGB | The pipeline produces AVIF and all other sizes itself |
| **Quality** | **90** | The file is compressed a second time; quality 80 shows double-compression artefacts |
| **Size** | **Long edge 4096 px**, "Don't Enlarge" | This is the ceiling for zoom |
| Limit file size | Off | Otherwise Lightroom silently lowers quality |
| Output sharpening | Screen, Standard | The pipeline sharpens downscaled variants itself |
| Metadata | All Metadata | The info panel is built from it |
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
| Recommended | Keywords | Tags |
| Recommended | GPS | Map, location line |
| Optional | Alt Text | `alt` attribute (falls back to title, then caption, then a text with the date) |
| Optional | Sublocation, City, State, Country | Human-readable place instead of raw coordinates |
| Ignored | Rating, colour label, custom fields | — |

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
- **Not supported yet:** video, and panoramas wider than 4096 px (see the roadmap in
  [architecture.md](architecture.md#10-status-and-roadmap)).
