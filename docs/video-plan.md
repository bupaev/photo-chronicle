# Video support: implementation plan (rev. 2, after the Codex review)

Status: implemented (phases A to D). Written on 2026-11-18 as a plan; revision 2 took in an adversarial
Codex review (gpt-6.2-sol, high). It is kept because the other documents and the pipeline refer to it for
the reasons behind the recipe, the metadata and the serving rules. How the site works now is in
architecture.md, ui-spec.md, access-control.md and publishing.md.

## Fixed decisions (owner)

- **Content.** Videos are content on par with photos. They appear in the timeline, albums, stories,
  search, map and the `/photo/<id>/` page, with the same privacy rules and share links.
- **Rendition.** One 1080p H.264/AAC MP4, made locally. Originals stay on the owner's computer. 4K
  maybe later, possibly from another host.
- **Grids.** A poster frame, a duration badge, and hover scrubbing on desktop through a 9-frame sprite.
  Nothing loads before the pointer is over the tile.
- **Photo page.** Play on click or Space. An opt-in "play automatically" preference (off by default).
- **Testing.** Tests use the owner's real Lightroom exports, kept local, never in the repository. CI and
  e2e use synthetic clips whose metadata layout copies the real exports.
- **Codec: H.264, not HEVC.** HEVC needs hardware support in Chrome and Edge, and Firefox support is
  partial, so it would need an H.264 fallback, which means two files. The record holds a list of
  sources, so HEVC or AV1 can be added in front later.

- **The people rule for videos is the same as for photos** (decided 2026-11-18). Lightroom's face
  recognition does not work on video, so the owner tags the people in a video with keywords by hand. A
  forgotten keyword is an accepted risk: the owner does not publish videos that compromise people.
  photo-export.md says this; the access-policy version does not change.

## Phase 0 findings (so far)

**0.1, the first export (2026-11-18).** Four clips in "20260112 - Verschneites Berlin", exported from
Lightroom as "Original":
- two Sony clips, previously converted with ffmpeg: HEVC Main 10, 3840×2160 and 2160×3840, 23.976 fps,
  SDR BT.709, no rotation;
- two Pixel 9 Pro clips: HEVC Main, 3840×2160, full-range `yuvj420p`, a rotation matrix of 90° on one,
  variable frame rate (about 29.99 fps on average), a third data stream (`MetaHandle`), and GPS in
  `UserData`, plus `Keys` make and model.

What the metadata shows:
- **None of the files carries Lightroom metadata.** There is no XMP, no keywords, no title or caption,
  and no sidecar file. The keywords "Private" and a person's name, which the owner typed in Lightroom on
  two clips, are not in the exported files. An "Original" export copies the camera file as it is. So the
  privacy rule cannot see them, and **the "private" clip would be published**. The metadata has to come
  another way (see the next steps).
- **Dates.** QuickTime `CreateDate` is UTC for both cameras: the Sony clip's 13:34 is 14:34 Berlin time,
  next to the photos at 14:22–14:32 (+01:00). The capture offset is not in the files. It has to come from
  the photos of the same folder or from the owner's time zone setting.
- **The recipe must handle:**
  - full-range input (`yuvj420p` → limited range);
  - the 10-bit input (→ `yuv420p`);
  - the rotation matrix;
  - VFR (→ CFR);
  - a data stream (`-dn`);
  - GPS in `UserData`.

**0.1b, the H.264 export (2026-11-18).** The same Pixel clip, with keywords and IPTC set in Lightroom,
was exported as H.264 and as Original.
- **The H.264 export still carries no keywords, title, description or IPTC.** Its XMP holds only
  technical `xmpDM` fields.
- It also **loses GPS**, and its `CreateDate` is the export time, not the capture time.
- The Original export is byte-for-byte the camera file, again with no Lightroom metadata.

So Lightroom Classic does not write catalogue metadata into exported videos at all. The owner keeps only
re-encoded HEVC archives, not camera originals. The **pipeline's source is the "Original" export**: one
generation of re-encoding, 4K HEVC → 1080p H.264, and no Lightroom H.264 step in between. Dates and GPS
come from that file. Keywords, title, caption and privacy must come from outside the file:
- **A.** Per-video entries in the album or story markdown (privacy, people, title, caption).
- **B.** Lightroom's "Save Metadata to File", which writes an `.xmp` sidecar beside the catalogue's copy,
  copied along by hand.
- **C.** Read-only lookup in the Lightroom catalogue (`.lrcat`, SQLite): match the video by original file
  name and capture time, and read keywords, title, caption and GPS as they are in Lightroom.

B is not possible: "Save Metadata to File" is disabled for video in Lightroom Classic 16.

**0.1c, a probe of the catalogue (2026-11-18).** Read-only, with the owner's 2026 catalogue.
- **Size.** The `.lrcat` file is 530 MB and holds 40 234 images, DB version 1504001. The 73 GB in the
  folder are previews (`*.lrdata`), which we never read.
- **Speed.** A lookup by original file name over `AgLibraryFile` → `Adobe_images`, with keywords
  (`AgLibraryKeywordImage`/`AgLibraryKeyword`) and caption (`AgLibraryIPTC`), took **about 20 ms**.
- **The full XMP is in the catalogue.** `Adobe_AdditionalMetadata.xmp` is zlib data behind a 4-byte
  length. Decoded with Node's built-in `node:sqlite` and `zlib`, with no new dependency, it holds
  `dc:title`, the description, keywords and IPTC fields (Category, Scene), exactly as Lightroom shows them.

So the pipeline can read **the same XMP as for photos** from the catalogue and run it through the
existing metadata mapping. It depends on only three tables and one column of the catalogue, which have
not changed for many Lightroom versions.

The safeguards:
- the catalogue is opened read-only (`immutable`), and the file is never written;
- at start the pipeline checks the schema (the tables and columns it needs, and the DB version). An
  unknown version or a missing column stops it with a clear error, never with silently missing privacy
  data;
- a video found in the content root but not in the catalogue is private with the reason `needs-review`;
- it is matched by original name and capture time; an ambiguous match makes the video private;
- per-video overrides in the album or story markdown (option A) remain as a fallback.

**Decision (owner, 2026-11-18): C, the catalogue, with A as the override.**

**Choosing the catalogue by year.** The owner keeps one catalogue folder per year, or per range of
years, under one root: `~/Pictures/Catalogs/cat2007-14`, `cat2015`, … `cat2023-25`, `cat2026`,
and also `cat2017usa`.
- **Configuration:** `CHRONICLE_LIGHTROOM_CATALOGS=<root>` in the local `.env`.
- **Folder rule:** a top-level folder named `cat<YYYY>[-<YY|YYYY>][suffix]` covers that year or that range
  of years. `cat2017usa` covers 2017 together with `cat2017`.
- **The current catalogue of a folder** is the most recently modified `*.lrcat` directly inside it. Older
  upgrade copies such as `-v13` and `-v13-4` sit beside it. Subfolders (`Backups`, `Old Lightroom
  Catalogs`, `Corrupt Catalogs`) are ignored.
- **Lookup order** for a video:
  1. the catalogues covering its capture year;
  2. the neighbouring year, because the QuickTime date is UTC and a New Year's Eve clip can fall into the
     other year;
  3. all the others.

  The first unique match wins. No match, or matches in two catalogues, makes the video private with the
  reason `needs-review`, listed in the pipeline summary.
- **Overrides:** an optional file `catalogs.yaml` in the content root can name an explicit catalogue for
  a year, for unusual layouts.
- **Opening the catalogues:** each catalogue is opened once per pipeline run, only when a video needs it,
  read-only, with its schema checked.

**The reader (`pipeline/lightroom-catalog.ts`, standalone, not wired into the pipeline yet).**
- `catalogs.yaml` is a map of year to the `.lrcat` path, e.g. `"2017": /Users/me/Pictures/CATALOGs/cat2017/cat2017.lrcat`;
  it replaces the discovered catalogues that cover only that year.
- `node:sqlite` is built in and unflagged on every Node in `engines` (22.23+, 24, 26); Node 22 and 24 print
  an `ExperimentalWarning` once.
- **Opening.** With no `-wal` or an empty one the file is opened with `immutable=1` (nothing is written, no
  side file appears). With a non-empty `-wal` (Lightroom open) immutable would hide the committed WAL
  frames, a just-typed `private` keyword among them, so the file is opened with `mode=ro` instead. SQLite
  would create a missing `-shm` even then, so without an existing `-shm`, or if the open fails (a lock),
  the catalogue is **unavailable**: `lookupVideo` answers `{status: "unavailable", catalogue, reason}`
  (also when another catalogue matched, because the unavailable one might hold a second match), and the
  log says once to close Lightroom and run again. The pipeline treats it like "not cached: private,
  `needs-review`", and "cached: use the cache with a warning". The log line on open names the DB version
  (`Adobe_DBVersion`), which is not a hard check.
- Match: base name (the export name with and without the `YYYYMMDD-` prefix, case-insensitive) plus
  extension, only `fileFormat = 'VIDEO'`. Lookup goes through three groups (covering the year, the year
  ±1, the rest); the first group with a match decides; two catalogues matching in it, or several rows in
  one catalogue that the time cannot separate, is `ambiguous`.
- **Capture time never accepts a match, it only breaks a tie.** Lightroom's `captureTime` is wall time
  without a zone; the file's QuickTime date is UTC. A row qualifies when its wall time, read as UTC,
  differs from the file's instant by a multiple of 15 minutes (any real zone offset) within 2 s, and
  exactly one row must qualify.
- It returns the decoded XMP string, the flat and the hierarchical (`People|Name`) keywords, the IPTC
  caption and the XMP title. `mapMetadata` works on ExifTool's tag object, not on an XMP string, so
  turning the XMP into that mapping is a later step.

**0.2, the ffmpeg recipe on the real clips (2026-11-18).** ffmpeg 9.0.2 (Homebrew), on the four
"Original" exports. The recipe in [Pipeline](#pipeline) passed on all of them:

| Clip | Source | Output | Time | Size |
|---|---|---|---|---|
| Sony, landscape, 7 s | HEVC Main 10, 3840×2160, 23.976 fps | 1920×1080, 23.976 CFR | 4 s | 7.6 MB |
| Sony, portrait, 5 s | HEVC Main 10, 2160×3840 | 1080×1920 | 2 s | 2.6 MB |
| Pixel, rotated 90°, 6.6 s | HEVC full range, VFR ~30 fps | 1080×1920, 30 CFR | 2 s | 4.5 MB |
| Pixel, night, 19.9 s | HEVC full range, VFR ~24.4 fps | 1920×1080, 30 CFR | 8 s | 17.6 MB |

- **Rotation:** autorotate bakes the matrix into the pixels. The output has no rotation side data
  (exiftool `Rotation: 0`), and the frame stands upright.
- **Range and depth:** `in_range=auto:out_range=tv` plus `format=yuv420p` converts full range and
  10 bit correctly. The night frame has the same brightness as the source (source luma max 253 →
  output 233, as 219/255 scaling predicts) and looks the same side by side.
- **CFR:** every output packet has the same duration (ffprobe), `r_frame_rate` = `avg_frame_rate`.
- **VFR source:** the night clip averages 24.4 fps. `fps=25` and `fps=30` give the same size within 1 %
  (duplicated frames cost almost nothing in H.264). Rule: if the source is VFR (`r_frame_rate` ≠
  `avg_frame_rate`), use 30; otherwise the source rate capped at 30.
- **Metadata:** with `-map_metadata -1 -map_metadata:s -1 -dn -fflags +bitexact`, exiftool `-a -G1`
  shows only zero dates and the handler names. No GPS, `Keys`, `UserData`, XMP, make or model. A byte
  scan of the outputs for "Pixel", "Google", "Sony", "ILCE", ISO 6709 coordinates and `mett` finds
  nothing. `+bitexact` removes the `Lavf` encoder tag. The x264 settings string stays in the stream; it
  holds encoder settings only.
- **`moov` before `mdat`:** yes, on all outputs (`ftyp`, `moov`, …).
- **Quality and size:** CRF 23 gives 4–9 Mbit/s for these clips; snow and night noise are the worst
  case. CRF 26 makes the night clip 35 % smaller (11.4 MB) with SSIM 0.982 against CRF 23. **Default:
  CRF 23**, one constant in the encoding identity, so changing it later re-encodes everything once.
  CRF 21 (the first draft) was not used: larger files for no visible gain on a phone or laptop.
- **Sprite:** 9 frames at the centres of 9 equal slices, cells with a 480 px long edge, a 3×3 grid
  (1440×810 or 810×1440). mozjpeg via sharp: q60 gives 80–110 KB, q50 gives 68–94 KB; AVIF q45 gives
  52–70 KB. **JPEG q60, stepping down to q50 and q40 while above 120 KB.** JPEG because a CSS
  background sprite needs no fallback.
- **Speed:** 2–8 s per clip on this Mac with `-preset slow`. A full re-encode of a few hundred short
  clips takes minutes, not hours.
- **Not yet covered:** HDR (no HDR clip in the test set; `zscale` is still needed only then), clips
  without audio, 60 fps, a source smaller than 1080p. These are covered by the synthetic fixtures in
  Phase A.

**0.3, delivery from the host (2026-11-18).** A synthetic MP4 (60 s, 1080p, 31 MB, no personal data)
was uploaded by hand to `media/_probe/` and `media-private/_probe/` in one FTP session (18 s for both),
tested, and removed. All requests were sent one at a time, 2 s apart.
- **Public, through the hCDN:** HEAD 200 with `Accept-Ranges: bytes`. `bytes=0-1`, a middle range and a
  suffix range give 206 with the right `Content-Range`. A range past the end gives 416. The first
  requests were `MISS`, the repeats `HIT`: the CDN caches the file and serves ranges from it. A full
  download ran at 9.4 MB/s with 0.12 s to the first byte. **The CDN is fine for public MP4; no bypass
  is needed.**
- **Private, through the gate** (Range support, commit b56a624, deployed): signed out, both a plain
  request and a ranged one give 404 with `private, no-store`.
- **Real Safari** (the owner, macOS and iOS): both copies, the private one signed in, start, seek
  quickly and survive leaving the page in the middle of playback.
- **No size limit for private videos** is needed at this scale: the stream is read in 64 KiB chunks
  and stops when the client leaves.
- **An incident:** one request timed out at the TCP connect while the site was up. check-host.net then
  showed photos.paulbu.com unreachable from two of eight European nodes for a minute while paulbu.com
  answered everywhere, and a single request from this machine a minute later got 200. It was a brief
  hCDN edge fault, not an IP block. The rule stays: on a connect timeout, stop and check from outside
  before sending anything more.

**Phase 0 is complete.** Phase A can start.

**Phase A status (2026-11-18).** Done: the record with `kind`, `artifactsOf` and every consumer on it,
the tuple's `duration` with the tolerant decoder, the catalogue reader, the video step (probe, encode,
validate, poster, sprite, cache outcomes, moves, prune, repair), dev-server Range, the MP4 leak check.
On the owner's content: 6 clips encoded in 30.5 s; 4 matched in `cat2026`; the clip with the `private`
keyword is private; the two test exports that are not in the catalogue are private `needs-review`; a
second run refreshes metadata only, in 0.5 s; the public renditions carry no location or device tags.
- **Found on real data:** for a video Lightroom stores the file's UTC instant as the capture time, so it
  is used as wall time only when it differs from that instant (an edit by the owner).
- **Open (not blocking B and C):** duration limits and the free-disk check, `--video-preset`, the Apple
  Live Photo identifier check, per-video overrides in the album or story markdown, and the HDR
  tone-map branch (this Mac's ffmpeg has no `zscale`; only the error message is tested).

**Phase B status (2026-11-18).** Done: the gate's Range and MP4 support, the share allowlist, htaccess types,
plan.ts and deploy rules for video names, the reclassification of the delete-later queue against the current
index (a queued public file whose record went private is deleted now, and the deploy asks for a CDN purge),
uploads through `.in.*` temporary names with a sweep of leftovers, and the e2e Range specs (static preview:
HEAD, first bytes, middle, 416; gate: signed in, anonymous 404, share guest inside and outside the allowlist).
The interrupted upload is tested with a stalled FIFO and a killed lftp. Notes: `astro preview` answers a
suffix range wrongly and sends no `Accept-Ranges` on HEAD, so the suffix range is asserted against the gate only;
the host's own Range behaviour is a Phase D check (`check:live`).

**Phase C status (2026-11-19).** Done and approved by the owner on the real clips: the grid badge and
hover scrubbing (mouse only, not under reduced motion), badges in the filmstrip, palette and story
cells, the player (no MP4 byte before Play, native controls, Space, arrows, zoom off, swipe on touch,
pause on pagehide), the autoplay preference (muted, off by default), and the video rows of the info
panel. The real-decode smoke test ran in branded Chrome and macOS WebKit. Found in review: durations
are rounded to the nearest second (as native players show them), and the Play triangle had a double
optical offset. The UI is English only, like the rest of the dictionary.

**Phase D status (2026-11-19).** Deployed to photos.paulbu.com; `check:live` (now seven requests,
including a public video Range request and a signed-out private video) passed 7/7. The owner checked
the real devices: all basic video functions work. Small UI/UX issues remain for the next step.

## Phase 0: verify the assumptions before any schema change

These checks run without changing any code that is committed. They take one evening.

1. **Lightroom exports (local).** The owner exports 2–3 clips into a test album:
   - one with a title, caption, keywords and GPS;
   - one with the keyword `private`;
   - one exported as **H.264** and one as **Original**;
   - if possible, one iPhone HDR clip and one Live Photo.

   Then run `exiftool -a -G1 -s` and `ffprobe -show_format -show_streams` on each, and write down:
   - which tags are embedded and whether a sidecar exists, with its name;
   - which date fields exist and their time zones;
   - whether keywords and HierarchicalSubject survive;
   - whether GPS survives;
   - the colour transfer (HDR or not) and the rotation.
2. **The ffmpeg recipe (local).** Try the recipe below on those clips and on synthetic edge cases:
   portrait, rotated, odd size, very small (no upscale), VFR, 29.97 fps, 60 fps, no audio, cover-art
   stream, HDR. Check that:
   - the output size and orientation are right;
   - the output is CFR and the audio is in sync;
   - `moov` comes before `mdat`;
   - `exiftool -a -G1` on the output shows no GPS, dates, XMP, `Keys`/`ItemList`/`UserData` items or
     `©xyz`;
   - the colours look right in Safari and Chrome.

   Decide whether `ffmpeg-full` (with `zscale`) is needed for HDR.
3. **Host delivery** on photos.paulbu.com (noindex, test content), with a hand-uploaded synthetic MP4
   of about 30 MB:
   - one public copy under `media/` and one private copy under `media-private/`;
   - the private copy is served by a **prototype** of the gate's Range code, kept on a branch.

   Do a small number of requests, one at a time, never a burst (see the IP-block lesson in
   publishing.md):
   - HEAD, `bytes=0-1`, a middle range, a suffix range;
   - one cold request and one warm one through the CDN;
   - the private copy signed in and signed out;
   - real Safari on macOS and iOS: start, seek, and leaving the page in the middle of playback.

   Write down how long the PHP stream lasts and whether LiteSpeed buffers it.
   Decide whether the CDN is fine for public MP4 or needs a bypass, and whether private videos need a
   size limit.

The findings are written into this file. Phase A starts only after that.

## Data model

A shared record base with a small discriminated union:

```ts
type MediaRecord = PhotoRecord | VideoRecord;          // in `photos` (name kept)
type VideoRecord = Base & { kind: "video"; video: VideoAttachment };
type PhotoRecord = Base & { kind: "photo" };

type VideoAttachment = {
  duration: number;                 // seconds, float, ≥ 0.1
  sources: Array<{ path: string; type: "video/mp4"; codec: "avc1"; width: number; height: number; bytes: number }>; // best first
  sprite: { path: string; columns: 3; rows: 3; frames: 9; cellWidth: number; cellHeight: number; times: number[] };
  hasAudio: boolean;
};
```

- **The base is the photo record of today.** The poster frame fills `variants` (the AVIF ladder and the
  JPEG), `thumbhash` and `color`. So covers, Open Graph, the map, search, the palette, story cells and the
  filmstrip get a picture without changes.
- **`width` and `height`** are the displayed size of the rendition (rotation applied).
- **One fingerprint for all artifacts of a video.** `hash8` is the first 8 hex digits of
  `sha256(source hash + encoding identity)`. The rendition, the sprite and every poster variant use it in
  their names. This makes the grid's derived sprite URL always right, and a new encoding renames
  everything at once.
- **Covers.** A video may be a cover, through its poster. It may also be the fallback cover. This is
  written down and tested.
- **Versions.** The index format version is bumped. The access-policy version stays the same, because
  the visibility rules do not change.
- **One artifact inventory.** `artifactsOf(record)` in `src/lib/media-spec.ts` lists every file of a
  record (poster variants, rendition, sprite) with its media root. **Every** consumer uses it, and no
  consumer lists files by hand:
  - prune and the deferred moves in the pipeline;
  - the share media allowlist;
  - the leak needles and hash exceptions;
  - the deploy media patterns, completeness check and `later.ts`/`media.ts`;
  - `publish-lib/plan.ts`;
  - the gate's share file pattern.

  A test lists each consumer.

**The wire format.** The grid tuple gains `duration`, after `dir`: 0 for a photo, an integer of at least
1 for a video (rounded to the nearest second, as native players show it; a 0.4 s clip shows 0:01). The grid derives only the **sprite** URL
(`spriteUrl(item)` from `id`, `takenAt`, `hash8` and `dir`). The player uses the source paths from the
record, which the build validates.

Rollout: for one release the decoder accepts both the old tuple length (`duration` = 0) and the new one.
A tab that still runs the old script and gets new data then does not break; the old decoder rejects the
longer tuple, and the existing reload path handles it. A stale tab is tested.

## Pipeline

**Classification** (`scan.ts`):
- `.mp4`, `.mov` and `.m4v` with a real moving-picture stream (ffprobe, `V` streams) are videos.
- A `.mov` with the same stem as an image in the same folder is treated as a **Live Photo companion**
  and skipped with an info line. The Apple content identifier is checked when present. Nothing is
  published for it.
- A file without a usable video stream is an error for that item only.

**Metadata** (the Lightroom catalogue for the descriptive fields, see "Choosing the catalogue by year";
exiftool-vendored for the file's own dates and GPS; ffprobe for the technical facts):
- **Descriptive fields** (title, caption, keywords, rating, GPS as edited in Lightroom) come from the
  XMP stored in the catalogue (`Adobe_AdditionalMetadata.xmp`) and go through the **same mapping as a
  photo's XMP**. The exported file carries none of them (Phase 0.1).
- **Privacy signals** are the **union** of the catalogue and the file: the `private` keyword, person
  keywords, and the hierarchical `People|…` keyword. A video that is not found in a catalogue, is found
  in two, or whose catalogue cannot be read is private with the reason `needs-review`.
- **Overrides:** a per-video entry in the album or story markdown wins over the catalogue.
- **Storage:** what the catalogue gives is stored in the pipeline cache and `.chronicle/index.json`,
  never written into the content root. Without the catalogue root configured or reachable, the cached
  values are used with a warning, and a video with no cached values is private (`needs-review`).
- **`takenAt`** keeps the repository's convention: wall time plus offset. The order of sources:
  1. a capture field with an offset (XMP `DateTimeOriginal`, or QuickTime `CreationDate` with a zone):
     the wall time and offset are kept as written;
  2. a UTC instant (`creation_time`, QuickTime `CreateDate`): converted only if a capture offset is
     known from another field;
  3. otherwise the file-name date at midnight, with a warning, as for photos.

  Zero dates and dates before 1990 or in the future are rejected. Tested: New Year rollover, a DST
  change, and that the result does not depend on the build machine's time zone.

**Encoding** (system ffmpeg and ffprobe; a capability check at start: version, `libx264`, `aac`, and
`zscale` + `tonemap` when an HDR source is present). The recipe, proven in Phase 0.2:

```
ffmpeg -nostdin -i in
  -map 0:V:0 -map 0:a:<chosen>?            # real video stream; audio = default track, else first usable
  -map_metadata -1 -map_metadata:s -1 -map_chapters -1 -dn -sn
  -vf "<hdr chain if HDR>,fps=<F>,scale=w=W:h=H:flags=lanczos:in_range=auto:out_range=tv,format=yuv420p,setsar=1"
  -c:v libx264 -profile:v high -level:v 4.1 -preset slow -crf 23 -maxrate 8M -bufsize 16M -g <2×F>
  -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv
  -c:a aac -b:a 128k -ac 2 -ar 48000
  -movflags +faststart -fflags +bitexact out.tmp.mp4
```

The arguments are passed as an array (no shell), so `?` and `:` need no quoting.

- **W and H are computed in TypeScript.** Start from the displayed (rotated) size, fit it inside
  1920×1080 or 1080×1920, never larger than the source, square pixels, rounded down to even numbers.
  ffmpeg's autorotate stays on, and the output is checked for no leftover rotation matrix.
- **Frame rate (F):** constant frame rate, the source rate capped at 30; a VFR source gets 30. If the rate metadata is missing or
  is nonsense, 30 is used.
- **HDR → SDR:** a linear-light chain with `zscale` + `tonemap`, outputting BT.709. If the source is
  HDR and the filters are missing, the error says what to do (`brew install ffmpeg-full`, or export SDR
  from Lightroom).
- **Validation before promotion.** The output is checked with ffprobe (stream count, codec, size,
  duration within 0.5 s of the source) and with exiftool (no personal metadata), and `moov` must come
  before `mdat`. Only then are the files renamed into place.

**Poster and sprite.** These come from the **rendition**, so they match what plays. They reuse the photo
encoder's sharp functions (variants, ThumbHash, colour), not `processPhoto`: the poster is not a source
file and has no identity of its own.
- **Poster:** the frame at 2 s, or at duration/2 for clips under 4 s.
- **Sprite:** 9 frames sampled at the middle of 9 equal bins of the output timeline, with bounded seeks.
  For very short clips the nearest decodable frame repeats. The cells keep the video's aspect ratio with
  a long edge of 480 px (480×270 for landscape). One JPEG (mozjpeg q60, stepping down to q50 and q40
  while above **120 KB**; Phase 0.2). The geometry for the CSS comes from `spriteGeometry(width, height)`.

**Cache and incrementality.** Three fingerprints per video:
- `source`: the bytes of the source file;
- `metadata`: the sidecar bytes and the mapping version;
- `encoding`: the recipe version, preset, filter chain, and the ffmpeg version and capabilities.

The outcomes:
- **reuse**: all three match and every artifact exists;
- **metadata refresh**: only `metadata` changed, so the index is updated and nothing is encoded;
- **re-encode**: `source` or `encoding` changed;
- **repair**: a poster or sprite file is missing or truncated, so it is made again from the existing
  rendition.

The deferred move between media roots validates the full artifact set first, and keeps the previous
cache entry when another item fails. A move interrupted halfway is tested. A source file that changes
during a run is detected (hash before and after) and that item is skipped.

**Costs and limits:**
- Videos are encoded one at a time, with progress output; `--video-preset` is for drafts and writes to
  its own temp folder.
- The duration and output-size limits come from Phase 0, for example: warn above 10 min, refuse above
  30 min unless forced.
- Free disk space is checked before encoding.
- A corrupt or unusable input fails that item only. The last good index and the cache work already done
  are kept.

## Serving

- **Public MP4s and sprites** are static files under `media/`, with LiteSpeed's native byte ranges. They
  are immutable because the names carry `hash8`. The CDN is used if Phase 0 shows that it handles ranges
  correctly; otherwise a bypass rule is added, or the CDN is turned off before video goes live.
  `AddType video/mp4 .mp4` goes in htaccess.
- **The gate** (private media and share guests):
  - Range is applied **after** authorisation and path confinement, on the size of the opened file.
  - Every file response says `Accept-Ranges: bytes`. **HEAD** gets the same status and headers as the GET
    (206 and `Content-Range` included), without a body.
  - A valid single-range GET gets **206** with an exact `Content-Range` and `Content-Length`.
  - A valid range that cannot be satisfied gets **416** with `Content-Range: bytes */size`.
  - Only `bytes=a-b`, `bytes=a-` and `bytes=-n` are understood (the end is clamped to the file).
    Several ranges, another unit, a malformed header, or an **`If-Range` that is not exactly the response's
    ETag** get a full **200**. Private media has no ETag (it is immutable), so any `If-Range` there is a
    mismatch; this is allowed by RFC 9110.
  - Streaming: 64 KiB reads with `fseek`/`fread`, output buffering off, `connection_aborted()` checked,
    `ignore_user_abort(false)`, `set_time_limit(0)`. A whole file is still sent with `readfile`.
  - `mp4` is in the private media types only (`GATE_MEDIA_TYPES`), never in the site types.
    All the existing private and LiteSpeed no-cache headers stay on 206 and 416 responses.
  - The PHP tests check the exact bytes of the body, not only the status.
- **`X-LiteSpeed-Location`** stays an optional prototype from Phase 0. It is used only if it works there
  with paths outside the docroot and Range.
- **Shares:** the allowlist comes from `artifactsOf`. Both checks stay: the requested name, and the
  confined real file.
- **Dev server:** `video/mp4` and Range support in the media middleware. It runs in dev only; the static
  preview and the PHP gate are tested on their own.

## Privacy, leaks, deploy

- **`check:leaks`:**
  - The needles include video ids and every artifact name from `artifactsOf`.
  - Public MP4s and sprites are read with exiftool, all groups (`-a -G1`), including QuickTime `Keys`,
    `ItemList`, `UserData`, timed metadata and XMP.
  - It fails on GPS (including `©xyz` and ISO 6709), on any non-zero date, on XMP, and on custom handler
    names.
  - Structural fields are allowed: generic handlers, colour information, zero timestamps.
- **`publish-lib/plan.ts`** classifies MP4 and sprite files with the same rules as image variants. A
  re-encode is "delete later"; a file that is no longer public is "delete now".
- **The delete-later queue** is checked against the current visibility on every deploy. If the current
  version of a queued file's item is no longer public, the old copy is deleted now, and the deploy says
  to clear the CDN cache for it.
- **FTPS:**
  - no partial upload under its real name: the host's Pure-FTPd uploads to `.in.<name>.` and renames
    (lftp's own `xfer:use-temp-file` collided with it and is off); leftovers are swept;
  - an interrupted transfer is tested;
  - the media mirrors keep `--ignore-time` (names are immutable) and check sizes.
- **Budget** (publishing.md):
  - about **61 MB a minute** of 1080p at the cap, often less;
  - 10 GB is about 2.5–3 hours;
  - traffic of 100 GB a month is about 1,600 one-minute views;
  - inodes: 1 rendition + 1 sprite + 6–7 poster variants per video, the same order as a photo.

## UI

**Grid tile:**
- The poster `<img>` as today, plus a duration badge (`aria-hidden`). The link's accessible name keeps
  the title or alt text and adds "video, 0:42" from the i18n dictionary.
- Scrubbing on `(hover: hover) and (pointer: fine)` only, and not under reduced motion:
  - one delegated listener on the grid container, `pointerover`/`pointerout` with `relatedTarget`
    checks, so it also works for tiles added later in the timeline;
  - the sprite is loaded on the first hover, and the poster stays visible until the sprite has decoded;
  - the overlay is reset on leaving the tile and on a bfcache restore.
- Tested on tiles added later and on hybrid touch devices.

**Photo page:**
- The poster is shown with the existing responsive `<picture>`, with a real **Play** button over it
  (with focus styles and a label from the i18n dictionary).
- The `<video>` element gets its `src` only when playback starts, so not a single MP4 byte is loaded
  before it is wanted. `play()` is called directly in the click or key handler.
- Native `controls` are used. Native seeking is enough for v1, so there are no custom seek keys.
- Space (a new named token in the shortcut registry) plays and pauses when focus is not on a native
  control. Left and Right navigate as before when focus is outside the player, and native controls keep
  their own keys. `L` stays the dimming key.
- Zoom is off for videos. Swipe navigation is still set up, separately from zoom. Neighbour warming
  preloads posters only, never video.
- `pagehide` pauses playback. A Back navigation from bfcache keeps the playhead and does not autoplay
  again.
- The info panel shows the duration, the resolution, whether there is audio, and the camera, if present.
- The filmstrip and the palette show the duration badge. A story cell shows the poster with the badge
  and links to the page.
- **Captions:** v1 has none. Optional WebVTT sidecars (`<file>.vtt`) are a follow-up, and they will
  follow the video's audience and artifact rules.

**Autoplay preference** ("Play videos automatically", off by default; a row in the settings panel):
- When it is on, the page attaches the source and calls `play()` with **muted** and inline playback.
- If the browser rejects it, the Play button stays.
- An unmute choice is kept for the session and applied on the next user gesture.
- It is never used in grids.
- Its behaviour on real Safari, iOS (Low Power and Low Data modes) and Chrome is checked in Phase D.

## Tests

- **Unit tests:**
  - the ffmpeg and ffprobe argument builders and the size fit (portrait, rotation, odd sizes, no
    upscale);
  - the fps policy;
  - the HDR detection;
  - the `takenAt` rules, including time zones;
  - the metadata merge, including the privacy union;
  - Live Photo detection;
  - the sprite times;
  - the cache outcomes;
  - `artifactsOf`, and that every consumer uses it;
  - the tuple encoding and decoding, including the old length;
  - the deploy and plan media rules, and the reclassification of the queue.
- **PHP:** the Range table (HEAD, `0-1`, middle, suffix, open-ended, too long, unsatisfiable,
  malformed, several ranges, `If-Range`), with exact bytes; share allowlist hit and miss.
- **Pipeline integration:**
  - synthetic clips made by ffmpeg: landscape with audio, portrait without audio, rotated, very short,
    VFR, with a cover-art stream, and an HDR-tagged one if `zscale` is present;
  - fictitious metadata written by exiftool in the layout Phase 0 found;
  - asserts the outputs and the stripped metadata, that a second run reuses everything, a metadata-only
    refresh, and the repair of a missing sprite.
- **E2E:**
  - the fixtures make public, private and unlisted clips, plus a shared one;
  - the grid badge and scrubbing, tested through state and requests;
  - the player DOM, the Play button, Space, the arrows, the autoplay preference;
  - Range checks against the static preview and the PHP gate (signed in, anonymous, share guest inside
    and outside the allowlist);
  - **a required real-decode smoke test** in Playwright's branded Chrome (`channel: "chrome"`) or in
    macOS WebKit: `currentTime` advances and a seek succeeds;
  - a stale tab (old tuple) does not break.
- **CI:**
  - ffmpeg is installed and its capabilities checked in every job that builds fixtures or runs the
    pipeline integration tests;
  - the fixture stamp includes the ffmpeg version and the helper sources.
- **Real devices** (Phase D): iOS Safari, macOS Safari, Chrome and Firefox on the deployed site.

## Phases

| Phase | Content | Done when |
|---|---|---|
| **0** | Owner's Lightroom exports inspected; ffmpeg recipe proven on real and synthetic clips; host delivery (origin, CDN, gate prototype, real Safari) | findings written here; recipe, sprite size, HDR approach, CDN decision and private size limit fixed |
| **A** | Schema with `kind`, `artifactsOf`, media-spec, pipeline (classification, metadata merge, encode, poster and sprite, cache, moves, repair, prune, summary), tuple field with the tolerant decoder, dev-server Range support, leak check, docs for export and the model | real and synthetic clips give correct records and files; no leaks; second run incremental |
| **B** | Gate Range support, MIME, share allowlist, htaccess, plan.ts and deploy rules, queue reclassification, temp-file uploads | PHP and e2e Range tests pass; interrupted upload tested |
| **C** | Grid badge and scrubbing, player, keys, autoplay preference, info panel, filmstrip, palette and story cells | e2e including the real-decode smoke test passes; owner approves visually |
| **D** | Real content on photos.paulbu.com, `check:live` extended with one public and one private Range request, device checks | owner signs off |

