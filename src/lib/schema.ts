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

export const photoSchema = z.object({
  /** Lowercased file name without extension. */
  id: z.string().min(1),
  /** Path relative to the content root, forward slashes. */
  file: z.string().min(1),
  albumId: z.string().min(1).nullable(),
  /** Pixels after applying EXIF orientation. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: z.number().positive(),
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

export const albumSchema = z.object({
  /** `<slugified-title>-<yyyy-mm-dd>`. */
  id: z.string().min(1),
  dirName: z.string().min(1),
  title: z.string().min(1),
  date: isoDate,
  /** Ascending by takenAt. */
  photoIds: z.array(z.string().min(1)).min(1),
  coverId: z.string().min(1),
});

export const chronicleIndexSchema = z
  .object({
    version: z.literal(1),
    /** Sorted by takenAt descending, then id. */
    photos: z.array(photoSchema),
    /** Sorted by date descending. */
    albums: z.array(albumSchema),
  })
  .superRefine((index, ctx) => {
    const photoIds = new Set(index.photos.map((photo) => photo.id));
    const albumIds = new Set(index.albums.map((album) => album.id));
    for (const photo of index.photos) {
      if (photo.albumId === null || albumIds.has(photo.albumId)) continue;
      ctx.addIssue({
        code: "custom",
        message: `Photo ${photo.id} references unknown album ${photo.albumId}`,
      });
    }
    for (const album of index.albums) {
      const unknown = album.photoIds.filter((id) => !photoIds.has(id));
      if (unknown.length > 0) {
        ctx.addIssue({
          code: "custom",
          message: `Album ${album.id} references unknown photos: ${unknown.join(", ")}`,
        });
      }
      if (!album.photoIds.includes(album.coverId)) {
        ctx.addIssue({
          code: "custom",
          message: `Album ${album.id} cover ${album.coverId} is not one of its photos`,
        });
      }
    }
  });

export type Photo = z.infer<typeof photoSchema>;
export type Album = z.infer<typeof albumSchema>;
export type ChronicleIndex = z.infer<typeof chronicleIndexSchema>;
export type Variant = z.infer<typeof avifVariantSchema>;
