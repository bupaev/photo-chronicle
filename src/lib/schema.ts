import { z } from "zod";
import {
  artifactsOf,
  mediaDirPrefix,
  pathWithoutPrefix,
  UNLISTED_SLUG_PATTERN,
} from "./media-spec.ts";

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const utcOffset = z.string().regex(/^[+-]\d{2}:\d{2}$/);
/** `[u/<slug>/ | private/]<year>/<id>.w<edge>.<hash8>.<ext>`, see `mediaDirPrefix` in media-spec. */
const mediaPath = z
  .string()
  .regex(/^(?:(?:u\/[A-Za-z0-9_-]{22}|private)\/)?\d{4}\/[^/]+\.w\d+\.[0-9a-f]{8}\.(avif|jpg)$/);

/** `[u/<slug>/ | private/]<year>/<id>.video.<hash8>.mp4`, the rendition of a video. */
const videoPath = z
  .string()
  .regex(/^(?:(?:u\/[A-Za-z0-9_-]{22}|private)\/)?\d{4}\/[^/]+\.video\.[0-9a-f]{8}\.mp4$/);
/** `[u/<slug>/ | private/]<year>/<id>.sprite.<hash8>.jpg`, the hover-scrub sprite of a video. */
const spritePath = z
  .string()
  .regex(/^(?:(?:u\/[A-Za-z0-9_-]{22}|private)\/)?\d{4}\/[^/]+\.sprite\.[0-9a-f]{8}\.jpg$/);

/** `[u/<slug>/ | private/]<year>/<id>.full.<hash8>.jpg`, the download of a photo. */
const downloadPathSchema = z
  .string()
  .regex(/^(?:(?:u\/[A-Za-z0-9_-]{22}|private)\/)?\d{4}\/[^/]+\.full\.[0-9a-f]{8}\.jpg$/);

/** A photo's download: a full-size JPEG at the source's own (oriented) size, with only the date and credit in it. */
const downloadSchema = z.object({
  path: downloadPathSchema,
  bytes: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const visibilitySchema = z.enum(["public", "unlisted", "private"]);

/**
 * The version of the access-control policy an index was written under (docs/access-control.md).
 * Bump it when the rules that decide `visibility` change in a way an older index cannot express.
 * The site, the leak check and the publish plan refuse an index of another version, and every
 * photo, album and story must say its `visibility` explicitly: an old or hand-edited index fails
 * the build instead of being read as public.
 */
export const ACCESS_POLICY_VERSION = 2;

const unlistedSlugSchema = z.string().regex(UNLISTED_SLUG_PATTERN);

/** A person in the index (`people.yaml` plus the names found in photos). Never shipped to the site's output. */
const personSchema = z.object({
  id: z.string().min(1),
  /** The name as Lightroom writes it. */
  name: z.string().min(1),
  /** On the owner's allowlist: a photo of this person stays public. */
  public: z.boolean(),
});

/** A face region, normalised to the image: top-left corner and size, each 0 to 1. */
const faceSchema = z.object({
  personId: z.string().min(1).optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

const avifVariantSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  path: mediaPath,
  bytes: z.number().int().positive(),
});

const cameraSchema = z.object({
  make: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
});

const exposureSchema = z.object({
  focalLength: z.number().positive().optional(),
  focalLength35: z.number().positive().optional(),
  aperture: z.number().positive().optional(),
  /** Display string as written by ExifTool: "1/60", "2", "0.3". */
  shutter: z.string().min(1).optional(),
  iso: z.number().positive().optional(),
});

const gpsSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

const locationSchema = z.object({
  sublocation: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  country: z.string().min(1).optional(),
});

/** What the pipeline reads from a photo's EXIF, XMP and IPTC (`pipeline/photo-metadata.ts`). */
export const photoMetadataSchema = z.object({
  /** Local wall-clock time without offset, e.g. "2026-09-10T14:31:53". */
  takenAt: localDateTime,
  /** e.g. "+01:00"; null when the file does not say. */
  utcOffset: utcOffset.nullable(),
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  alt: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)),
  /** The tags this photo was chosen to stand for: written twice in the file (docs/photo-export.md). */
  coverTags: z.array(z.string().min(1)).optional(),
  camera: cameraSchema.optional(),
  lens: z.string().min(1).optional(),
  exposure: exposureSchema.optional(),
  gps: gpsSchema.optional(),
  location: locationSchema.optional(),
});

/** What a video adds to the shared record: the rendition(s), the scrub sprite and the facts the player needs. */
const videoAttachmentSchema = z
  .object({
    /** Seconds. */
    duration: z.number().min(0.1),
    /** Best first. */
    sources: z
      .array(
        z.object({
          path: videoPath,
          type: z.literal("video/mp4"),
          codec: z.literal("avc1"),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
          bytes: z.number().int().positive(),
        }),
      )
      .min(1),
    sprite: z.object({
      path: spritePath,
      columns: z.literal(3),
      rows: z.literal(3),
      frames: z.literal(9),
      cellWidth: z.number().int().positive(),
      cellHeight: z.number().int().positive(),
      /** Second of the video each frame was taken at. */
      times: z.array(z.number().min(0)).length(9),
    }),
    hasAudio: z.boolean(),
  })
  .superRefine((video, ctx) => {
    if (video.sprite.times.some((time) => time > video.duration)) {
      ctx.addIssue({
        code: "custom",
        path: ["sprite", "times"],
        message: `Sprite times must lie within the duration (${video.duration} s)`,
      });
    }
  });

/** The fields every record has, photo or video. A video's poster frame fills `variants`, `thumbhash`. */
const baseRecordSchema = z.object({
  /** Lowercased file name without extension. */
  id: z.string().min(1),
  /** Path relative to the content root, forward slashes. */
  file: z.string().min(1),
  /** Public album the photo's folder belongs to; null for folders without album markdown. */
  albumId: z.string().min(1).nullable(),
  /** Story the photo's folder belongs to. Mutually exclusive with `albumId`. */
  storyId: z.string().min(1).optional(),
  /** Pixels after applying EXIF orientation. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: z.number().positive(),
  ...photoMetadataSchema.shape,
  /** Ids of the people recognised in the photo (`people` of the index). Empty by default. */
  people: z.array(z.string().min(1)).default([]),
  /** Face regions (normalised), for a future people feature. */
  faces: z.array(faceSchema).optional(),
  /** The strictest of the photo's own rule (keyword, people) and its album's or story's. Always explicit. */
  visibility: visibilitySchema,
  /** Why it is not public: `keyword`, `person:<id>`, `album:<id>`, `story:<id>`. */
  visibilityReasons: z.array(z.string().min(1)).default([]),
  /** Base64 ThumbHash placeholder. */
  thumbhash: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
  /** Hex SHA-256 of the source file bytes. */
  sourceHash: z.string().regex(/^[0-9a-f]{64}$/),
  variants: z.object({
    /** Ascending by width. */
    avif: z.array(avifVariantSchema).min(1),
    jpeg: avifVariantSchema,
  }),
});

const photoRecordSchema = baseRecordSchema.extend({ kind: z.literal("photo"), download: downloadSchema });
const videoRecordSchema = baseRecordSchema.extend({
  kind: z.literal("video"),
  video: videoAttachmentSchema,
});
/** A record of `photos` (the name is kept): a photo, or a video whose poster frame acts as its photo. */
const photoSchema = z.discriminatedUnion("kind", [photoRecordSchema, videoRecordSchema]);

const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/** Fields shared by albums and stories (the markdown front matter, resolved). */
const collectionFields = {
  /** `<slugified-title>-<yyyy-mm-dd>`. */
  id: z.string().min(1),
  dirName: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  date: isoDate,
  place: z.string().min(1).optional(),
  coordinates: coordinatesSchema.optional(),
  /** Ascending by takenAt. */
  photoIds: z.array(z.string().min(1)).min(1),
  coverId: z.string().min(1),
  /** From the front matter; the audience filter keeps only what the visitor may see. Always explicit. */
  visibility: visibilitySchema,
  /** The secret path segment of an unlisted album or story (`/u/<slug>/`). */
  unlistedSlug: unlistedSlugSchema.optional(),
};

const albumSchema = z.object({
  ...collectionFields,
  type: z.enum(["event", "place"]),
  /** Sanitised HTML of the markdown body: paragraphs with inline formatting. */
  descriptionHtml: z.string().min(1).optional(),
});

const widthPercent = z.number().positive().max(100);

const storyCellSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("photo"),
    photoId: z.string().min(1),
    /** Resolved share of the row, 0 to 100 (explicit from the markdown or the equal share). */
    widthPercent,
  }),
  z.object({
    kind: z.literal("text"),
    /** Sanitised HTML. */
    html: z.string().min(1),
    widthPercent,
  }),
]);

const storyBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    /** Sanitised HTML of ordinary markdown. */
    html: z.string().min(1),
  }),
  z.object({
    kind: z.literal("layout"),
    rows: z.array(z.object({ cells: z.array(storyCellSchema).min(1) })).min(1),
  }),
]);

const storySchema = z.object({
  ...collectionFields,
  blocks: z.array(storyBlockSchema),
});

/**
 * The format of `index.json`. Bump it when a record's shape changes. 3: every record has a `kind`
 * (`photo` | `video`) and a video carries `video`. 4: every photo has a `download` (a video has none). The site and the publish tools refuse another
 * version; the pipeline writes a new one on its next run.
 */
export const INDEX_FORMAT_VERSION = 4;

export const chronicleIndexSchema = z
  .object({
    version: z.literal(INDEX_FORMAT_VERSION, {
      error: `The index is not of format ${INDEX_FORMAT_VERSION} (an older pipeline wrote it): run "pnpm pipeline" again.`,
    }),
    /** The access-control policy the pipeline applied; see `ACCESS_POLICY_VERSION`. */
    accessPolicy: z.literal(ACCESS_POLICY_VERSION, {
      error: `The index was not written under access policy ${ACCESS_POLICY_VERSION} (an older pipeline wrote it): run "pnpm pipeline" again.`,
    }),
    /** Sorted by takenAt descending, then id. */
    photos: z.array(photoSchema),
    /** Sorted by date descending. */
    albums: z.array(albumSchema),
    /** Sorted by date descending. */
    stories: z.array(storySchema),
    /** Everyone found in the photos, with the allowlist flag. */
    people: z.array(personSchema).default([]),
  })
  .superRefine((index, ctx) => {
    const photoIds = new Set(index.photos.map((photo) => photo.id));
    const albumIds = new Set(index.albums.map((album) => album.id));
    const storyIds = new Set(index.stories.map((story) => story.id));
    const collections = new Map([...index.albums, ...index.stories].map((entry) => [entry.id, entry]));
    for (const collection of collections.values()) {
      if (collection.visibility === "unlisted" && collection.unlistedSlug === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `${collection.id} is unlisted but has no unlisted slug`,
        });
      }
    }
    for (const photo of index.photos) {
      if (photo.albumId !== null && !albumIds.has(photo.albumId)) {
        ctx.addIssue({
          code: "custom",
          message: `Photo ${photo.id} references unknown album ${photo.albumId}`,
        });
      }
      if (photo.storyId !== undefined && !storyIds.has(photo.storyId)) {
        ctx.addIssue({
          code: "custom",
          message: `Photo ${photo.id} references unknown story ${photo.storyId}`,
        });
      }
      // The site builds grid URLs from the capture year (`media.ts`): the files must be there,
      // under the prefix of the photo's audience.
      const year = photo.takenAt.slice(0, 4);
      const owner = collections.get(photo.storyId ?? photo.albumId ?? "");
      const slug = photo.visibility === "unlisted" ? owner?.unlistedSlug : undefined;
      if (photo.visibility === "unlisted" && slug === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `Photo ${photo.id} is unlisted but its album or story has no unlisted slug`,
        });
      }
      const prefix = photo.visibility === "unlisted" && slug === undefined
        ? undefined
        : mediaDirPrefix(photo.visibility, slug);
      for (const { path } of artifactsOf(photo)) {
        if (!pathWithoutPrefix(path).startsWith(`${year}/`)) {
          ctx.addIssue({
            code: "custom",
            message: `Photo ${photo.id}: ${path} is not in the folder of its capture year ${year}`,
          });
        }
        if (prefix !== undefined && path !== `${prefix}${pathWithoutPrefix(path)}`) {
          ctx.addIssue({
            code: "custom",
            message: `Photo ${photo.id}: ${path} is not where a ${photo.visibility} photo's media belongs`,
          });
        }
      }
      if (photo.albumId !== null && photo.storyId !== undefined) {
        ctx.addIssue({
          code: "custom",
          message: `Photo ${photo.id} is in both an album and a story`,
        });
      }
    }
    for (const id of albumIds) {
      if (storyIds.has(id)) {
        ctx.addIssue({
          code: "custom",
          message: `Id ${id} is used by an album and a story`,
        });
      }
    }
    for (const collection of [...index.albums, ...index.stories]) {
      const unknown = collection.photoIds.filter((id) => !photoIds.has(id));
      if (unknown.length > 0) {
        ctx.addIssue({
          code: "custom",
          message: `${collection.id} references unknown photos: ${unknown.join(", ")}`,
        });
      }
      if (!collection.photoIds.includes(collection.coverId)) {
        ctx.addIssue({
          code: "custom",
          message: `${collection.id} cover ${collection.coverId} is not one of its photos`,
        });
      }
    }
    for (const story of index.stories) {
      for (const block of story.blocks) {
        if (block.kind !== "layout") continue;
        for (const cell of block.rows.flatMap((row) => row.cells)) {
          if (cell.kind === "photo" && !story.photoIds.includes(cell.photoId)) {
            ctx.addIssue({
              code: "custom",
              message: `Story ${story.id} uses photo ${cell.photoId} that is not in its folder`,
            });
          }
        }
      }
    }
  });

/**
 * The photo record as the pipeline's own cache reads it: caches from before every photo carried an
 * explicit `visibility` still parse (a cached record's visibility is never used, it is decided again
 * from the facts on every run). The index and the site use `photoSchema`, which has no default.
 */
export const cachedPhotoSchema = z.preprocess(
  // A cache written before `kind` existed holds photos only; keep it instead of encoding everything again.
  (value) =>
    typeof value === "object" && value !== null && !("kind" in value)
      ? { ...value, kind: "photo" }
      : value,
  z.discriminatedUnion("kind", [
    // A cache written before downloads existed has none; the pipeline makes it without re-encoding the photo.
    photoRecordSchema.extend({
      visibility: visibilitySchema.default("public"),
      download: downloadSchema.optional(),
    }),
    videoRecordSchema.extend({ visibility: visibilitySchema.default("public") }),
  ]),
);

/** A record of the index: a photo or a video (`kind`). */
export type Photo = z.infer<typeof photoSchema>;
export type PhotoRecord = z.infer<typeof photoRecordSchema>;
/** A photo's download, as the index records it. */
export type Download = z.infer<typeof downloadSchema>;
/** A record as the pipeline's cache holds it: a photo may still lack its `download`. */
export type CachedPhoto = z.infer<typeof cachedPhotoSchema>;
export type VideoRecord = z.infer<typeof videoRecordSchema>;
export type VideoAttachment = z.infer<typeof videoAttachmentSchema>;
export type PhotoMetadata = z.infer<typeof photoMetadataSchema>;
export type Album = z.infer<typeof albumSchema>;
export type Story = z.infer<typeof storySchema>;
export type StoryBlock = z.infer<typeof storyBlockSchema>;
export type StoryCell = z.infer<typeof storyCellSchema>;
export type ChronicleIndex = z.infer<typeof chronicleIndexSchema>;
export type Variant = z.infer<typeof avifVariantSchema>;
export type Person = z.infer<typeof personSchema>;
