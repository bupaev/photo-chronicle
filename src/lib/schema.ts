import { z } from "zod";

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const utcOffset = z.string().regex(/^[+-]\d{2}:\d{2}$/);
const mediaPath = z.string().regex(/^\d{4}\/[^/]+\.w\d+\.[0-9a-f]{8}\.(avif|jpg)$/);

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
  camera: cameraSchema.optional(),
  lens: z.string().min(1).optional(),
  exposure: exposureSchema.optional(),
  gps: gpsSchema.optional(),
  location: locationSchema.optional(),
});

export const photoSchema = z.object({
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

export const chronicleIndexSchema = z
  .object({
    version: z.literal(2),
    /** Sorted by takenAt descending, then id. */
    photos: z.array(photoSchema),
    /** Sorted by date descending. */
    albums: z.array(albumSchema),
    /** Sorted by date descending. */
    stories: z.array(storySchema),
  })
  .superRefine((index, ctx) => {
    const photoIds = new Set(index.photos.map((photo) => photo.id));
    const albumIds = new Set(index.albums.map((album) => album.id));
    const storyIds = new Set(index.stories.map((story) => story.id));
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
      // The site builds grid URLs from the capture year (`media.ts`): the files must be there.
      const year = photo.takenAt.slice(0, 4);
      for (const { path } of [...photo.variants.avif, photo.variants.jpeg]) {
        if (path.startsWith(`${year}/`)) continue;
        ctx.addIssue({
          code: "custom",
          message: `Photo ${photo.id}: ${path} is not in the folder of its capture year ${year}`,
        });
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

export type Photo = z.infer<typeof photoSchema>;
export type PhotoMetadata = z.infer<typeof photoMetadataSchema>;
export type Album = z.infer<typeof albumSchema>;
export type Story = z.infer<typeof storySchema>;
export type StoryBlock = z.infer<typeof storyBlockSchema>;
export type StoryCell = z.infer<typeof storyCellSchema>;
export type ChronicleIndex = z.infer<typeof chronicleIndexSchema>;
export type Variant = z.infer<typeof avifVariantSchema>;
