/**
 * The media variant specification, shared by the pipeline (which writes the files) and the site
 * (which builds URLs and `srcset`s for them). Pure: no Node and no DOM, so both can import it.
 * Encoding quality is not part of it; that lives in `pipeline/photo-variants.ts`.
 */

/**
 * Long edges of the AVIF variants, ascending. A variant larger than the source is skipped. Every
 * role below is an explicit value that must be one of these (`media-spec.test.ts`), so adding a
 * size never shifts a role.
 */
export const AVIF_LONG_EDGES = [400, 800, 1600, 2560, 4096] as const;

/** Long edge of the JPEG fallback / social image. */
export const JPEG_LONG_EDGE = 2048;

/** Smallest variant: filmstrip, palette and map thumbnails. */
export const THUMBNAIL_EDGE = 400;
/** `src` fallback of a grid image (the middle of its `srcset`). */
export const GRID_FALLBACK_EDGE = 800;
/** Largest variant a grid or card `srcset` may reference. */
export const GRID_MAX_EDGE = 1600;
/** Smallest variant used as the `src` of a large (cover, story) image. */
export const COVER_SRC_EDGE = 1600;
/** Largest variant the photo page `srcset` may reference. */
export const PHOTO_MAX_EDGE = 2560;
/** Loaded only when the visitor zooms. */
export const ZOOM_EDGE = 4096;

/**
 * Long edges of the AVIF variants emitted for a photo: the standard sizes up to the source, plus
 * the source size itself when it is smaller than the largest standard size.
 */
export function avifLongEdges(width: number, height: number): number[] {
  const source = Math.max(width, height);
  const edges: number[] = AVIF_LONG_EDGES.filter((edge) => edge <= source);
  if (ZOOM_EDGE > source && !edges.includes(source)) edges.push(source);
  return edges.sort((a, b) => a - b);
}

/** The AVIF edges a grid or card `srcset` uses. */
export function gridEdges(width: number, height: number): number[] {
  return avifLongEdges(width, height).filter((edge) => edge <= GRID_MAX_EDGE);
}

/** The AVIF edges the photo page `srcset` uses; a source below every standard size keeps its own. */
export function photoPageEdges(width: number, height: number): number[] {
  const all = avifLongEdges(width, height);
  const usable = all.filter((edge) => edge <= PHOTO_MAX_EDGE);
  return usable.length > 0 ? usable : all.slice(0, 1);
}

/** Scales so that the long edge is exactly `longEdge`; the short edge is rounded. */
export function scaleToLongEdge(
  width: number,
  height: number,
  longEdge: number,
): { width: number; height: number } {
  if (width >= height) {
    return {
      width: longEdge,
      height: Math.max(1, Math.round((height * longEdge) / width)),
    };
  }
  return {
    width: Math.max(1, Math.round((width * longEdge) / height)),
    height: longEdge,
  };
}

/** `<year>/<photoId>.w<longEdge>.<hash8>.<ext>`; a prefix (`mediaDirPrefix`) goes in front of it. */
export function variantPath(
  year: string,
  photoId: string,
  longEdge: number,
  hash8: string,
  extension: "avif" | "jpg" = "avif",
): string {
  return `${year}/${photoId}.w${longEdge}.${hash8}.${extension}`;
}

/** `<year>/<id>.video.<hash8>.mp4`: the rendition a video plays; a prefix goes in front of it. */
export function videoRenditionPath(year: string, id: string, hash8: string): string {
  return `${year}/${id}.video.${hash8}.mp4`;
}

/**
 * `<year>/<id>.full.<hash8>.jpg`: the download of a photo, a full-size JPEG at the source's own size; a prefix
 * goes in front of it. Its `hash8` is not the variants' (see `downloadHash8` in `pipeline/photo-variants.ts`).
 */
export function downloadPath(year: string, id: string, hash8: string): string {
  return `${year}/${id}.full.${hash8}.jpg`;
}

/** Whether a media path (or file name) is a photo's download (`.full.<hash8>.jpg`). */
export function isDownloadPath(path: string): boolean {
  return /\.full\.[0-9a-f]{8}\.jpg$/.test(path);
}

/** `<year>/<id>.sprite.<hash8>.jpg`: the 3 by 3 sprite of a video's frames; a prefix goes in front of it. */
export function spritePath(year: string, id: string, hash8: string): string {
  return `${year}/${id}.sprite.${hash8}.jpg`;
}

/** Cells of a video's sprite: 3 columns by 3 rows, in reading order (the pipeline lays the frames out the same way). */
export const SPRITE_COLUMNS = 3;
export const SPRITE_ROWS = 3;

/** Long edge of one sprite cell. */
export const SPRITE_LONG_EDGE = 480;

/**
 * Size of one cell of a video's sprite: the long edge is `SPRITE_LONG_EDGE`, the short edge keeps the
 * aspect ratio and is rounded to an even number (at least 2), as the encoder needs.
 */
export function spriteGeometry(
  width: number,
  height: number,
): { cellWidth: number; cellHeight: number } {
  const scaled = scaleToLongEdge(width, height, SPRITE_LONG_EDGE);
  const even = (value: number): number => Math.max(2, 2 * Math.round(value / 2));
  return { cellWidth: even(scaled.width), cellHeight: even(scaled.height) };
}

/** Who may see a photo (or an album, or a story). Strictest wins: private > unlisted > public. */
export type Visibility = "public" | "unlisted" | "private";

/** 22 characters of base64url: the secret segment of an unlisted section's URL and media folder. */
export const UNLISTED_SLUG_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** Folder, under the media root, of the files of private photos (a separate root on disk). */
const PRIVATE_MEDIA_DIR = "private";

/**
 * The folder prefix of a photo's media path: nothing for a public photo (`2026/…`),
 * `u/<slug>/` for an unlisted one, `private/` for a private one. Paths in the index are relative to
 * a virtual media root; `splitMediaPath` says where on disk each really is.
 */
export function mediaDirPrefix(visibility: Visibility, unlistedSlug?: string): string {
  if (visibility === "private") return `${PRIVATE_MEDIA_DIR}/`;
  if (visibility === "unlisted") {
    if (unlistedSlug === undefined) throw new Error("An unlisted photo needs the slug of its section");
    return `u/${unlistedSlug}/`;
  }
  return "";
}

const PREFIX = /^(?:u\/[A-Za-z0-9_-]{22}\/|private\/)/;

/** The audience prefix of a media path (`""`, `u/<slug>/` or `private/`). */
export function pathPrefix(path: string): string {
  return PREFIX.exec(path)?.[0] ?? "";
}

/** The path without its audience prefix: `<year>/<id>.w<edge>.<hash8>.<ext>`. */
export function pathWithoutPrefix(path: string): string {
  return path.replace(PREFIX, "");
}

/**
 * Where a media path lives on disk, relative to the pipeline output folder: `media/<path>`, except
 * private files, which are in a root of their own, `media-private/<year>/…`, that is never published.
 */
export function mediaDiskPath(path: string): string {
  return path.startsWith(`${PRIVATE_MEDIA_DIR}/`)
    ? `media-private/${path.slice(PRIVATE_MEDIA_DIR.length + 1)}`
    : `media/${path}`;
}

/** The part of a record `artifactsOf` reads (the index record satisfies it). */
export type ArtifactRecord = {
  variants: { avif: readonly { path: string }[]; jpeg: { path: string } };
  /** A photo's download; a video has none (its download is its rendition). */
  download?: { path: string };
  video?: { sources: readonly { path: string }[]; sprite: { path: string } };
};

/** Which media root a file is on: `private` is never published (see `mediaDiskPath`), `public` is. */
type MediaRoot = "public" | "private";

/** What a file is: an AVIF variant, the JPEG, a photo's download, a video rendition or a video sprite. */
type ArtifactRole = "avif" | "jpeg" | "download" | "video" | "sprite";

/** One file of a record: its path in the index, the media root it is on, and what it is. */
type Artifact = { path: string; root: MediaRoot; role: ArtifactRole };

/** The media root a path (with its audience prefix) lives on. */
export function mediaRootOf(path: string): MediaRoot {
  return path.startsWith(`${PRIVATE_MEDIA_DIR}/`) ? "private" : "public";
}

/**
 * Every media file of a record, with its media root: the AVIF variants (ascending) and the JPEG, then a
 * photo's download, then, for a video, its renditions (best first) and its sprite. The single inventory that prune, the share
 * allowlist, the leak check, the deploy and the publish plan must use instead of listing files by hand.
 */
export function artifactsOf(record: ArtifactRecord): Artifact[] {
  const entries: { path: string; role: ArtifactRole }[] = [
    ...record.variants.avif.map((variant) => ({ path: variant.path, role: "avif" as const })),
    { path: record.variants.jpeg.path, role: "jpeg" },
    ...(record.download === undefined ? [] : [{ path: record.download.path, role: "download" as const }]),
    ...(record.video === undefined
      ? []
      : [
          ...record.video.sources.map((source) => ({ path: source.path, role: "video" as const })),
          { path: record.video.sprite.path, role: "sprite" as const },
        ]),
  ];
  return entries.map((entry) => ({ ...entry, root: mediaRootOf(entry.path) }));
}

/**
 * The tail of every media file name `artifactsOf` lists, as a regular expression source: a poster variant
 * (`.w<edge>.<hash8>.avif|jpg`), a photo's download (`.full.<hash8>.jpg`), a video rendition
 * (`.video.<hash8>.mp4`) or a sprite (`.sprite.<hash8>.jpg`).
 * Deploy, later.ts and the publish plan build their patterns from it; the gate's PHP pattern mirrors it.
 */
export const MEDIA_FILE_TAIL = String.raw`\.(?:w\d+\.[0-9a-f]{8}\.(?:avif|jpg)|full\.[0-9a-f]{8}\.jpg|video\.[0-9a-f]{8}\.mp4|sprite\.[0-9a-f]{8}\.jpg)`;
