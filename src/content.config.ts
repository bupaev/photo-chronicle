import { existsSync } from "node:fs";
import { relative } from "node:path";
import { defineCollection } from "astro:content";
import { file } from "astro/loaders";
import { z } from "zod";
import { chronicleIndexPath } from "@/lib/build/chronicle-paths";
import { albumSchema, photoSchema, storySchema } from "@/lib/schema";

const indexPath = chronicleIndexPath();
if (!existsSync(indexPath)) {
  throw new Error(`Photo index not found at ${indexPath}. Run "pnpm pipeline" first.`);
}

const rawIndexSchema = z.object({
  version: z.literal(2),
  photos: z.array(z.record(z.string(), z.unknown())),
  albums: z.array(z.record(z.string(), z.unknown())),
  stories: z.array(z.record(z.string(), z.unknown())),
});

/**
 * Astro's `file()` loader logs and swallows parser errors, so the parser only checks the
 * file's shape. Each entry is validated by the collection `schema` (which fails the build),
 * and `src/lib/build/chronicle.ts` validates the whole index, cross-references included.
 */
function parseIndex(text: string) {
  return rawIndexSchema.parse(JSON.parse(text));
}

const loaderPath = relative(process.cwd(), indexPath);

export const collections = {
  photos: defineCollection({
    loader: file(loaderPath, { parser: (text) => parseIndex(text).photos }),
    schema: photoSchema,
  }),
  albums: defineCollection({
    loader: file(loaderPath, { parser: (text) => parseIndex(text).albums }),
    schema: albumSchema,
  }),
  stories: defineCollection({
    loader: file(loaderPath, { parser: (text) => parseIndex(text).stories }),
    schema: storySchema,
  }),
};
