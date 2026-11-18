# Video support: implementation plan (rev. 2, after the Codex review)

Status: plan, 2026-11-18. Not implemented. Revision 2 takes in an adversarial Codex review
(gpt-6.2-sol, high) of revision 1. When the work is done, the lasting parts move into
architecture.md, development.md, access-control.md, photo-export.md and publishing.md, and this file is
deleted.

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
1 for a video (rounded up, so a 0.4 s clip shows 0:01). The grid derives only the **sprite** URL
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

**Metadata** (exiftool-vendored, as for photos; ffprobe for the technical facts):
- **Descriptive fields** (title, caption, keywords for display, rating) come from the sidecar
  `<file>.xmp` when it exists, else from the embedded data. The sidecar names follow the Phase 0
  findings.
- **Privacy signals** are the **union** of the embedded data and the sidecar: the `private` keyword,
  person keywords, and the hierarchical `People|…` keyword. A sidecar that exists but cannot be read
  makes the video private, with the reason `needs-review`.
- **`takenAt`** keeps the repository's convention: wall time plus offset. The order of sources:
  1. a capture field with an offset (XMP `DateTimeOriginal`, or QuickTime `CreationDate` with a zone):
     the wall time and offset are kept as written;
  2. a UTC instant (`creation_time`, QuickTime `CreateDate`): converted only if a capture offset is
     known from another field;
  3. otherwise the file-name date at midnight, with a warning, as for photos.

  Zero dates and dates before 1990 or in the future are rejected. Tested: New Year rollover, a DST
  change, and that the result does not depend on the build machine's time zone.

**Encoding** (system ffmpeg and ffprobe; a capability check at start: version, `libx264`, `aac`, and
`zscale` + `tonemap` when an HDR source is present). This is the recipe to check in Phase 0:

```
ffmpeg -nostdin -i in
  -map 0:V:0 -map 0:a:<chosen>?            # real video stream; audio = default track, else first usable
  -map_metadata -1 -map_metadata:s -1 -map_chapters -1 -dn -sn
  -vf "<hdr chain if HDR>,scale=W:H:flags=lanczos,setsar=1,fps='min(source_fps,30)'"
  -c:v libx264 -profile:v high -preset slow -crf 21 -maxrate 8M -bufsize 16M -pix_fmt yuv420p
  -color_primaries bt709 -color_trc bt709 -colorspace bt709
  -c:a aac -b:a 128k -ac 2
  -movflags +faststart -fflags +bitexact out.tmp.mp4
```

- **W and H are computed in TypeScript.** Start from the displayed (rotated) size, fit it inside
  1920×1080 or 1080×1920, never larger than the source, square pixels, rounded down to even numbers.
  ffmpeg's autorotate stays on, and the output is checked for no leftover rotation matrix.
- **Frame rate:** constant frame rate, the source rate capped at 30. If the rate metadata is missing or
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
  a long edge of 480 px (480×270 for landscape). One AVIF, budget **≤ 120 KB**, checked in Phase 0 on real
  footage. The geometry for the CSS comes from `spriteGeometry(width, height)`.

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
  - **HEAD** ignores Range and returns the full headers.
  - A valid single-range GET gets **206** with an exact `Content-Range` and `Content-Length`.
  - A valid range that cannot be satisfied gets **416** with `Content-Range: bytes */size`.
  - Several ranges, a malformed header, or **any `If-Range`** get a full **200**. There is no strong
    validator yet, so `If-Range` is always treated as a mismatch; this is allowed by RFC 9110.
  - Streaming: 1 MiB reads, output buffering off, `connection_aborted()` checked, `ignore_user_abort(false)`.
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
  - `xfer:use-temp-file yes` and `xfer:temp-file-name .in.*`, so a partial upload is never visible
    under its real name;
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

