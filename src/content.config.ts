import { defineCollection } from "astro:content";
import { chronicleIndexLoader } from "@/lib/build/index-loader";
import { chronicleIndexPath } from "@/lib/build/chronicle-paths";
import { chronicleIndexSchema } from "@/lib/schema";

/**
 * The whole photo index is one entry of one collection: parsed once and validated once, by the
 * collection schema (every field and every cross-reference). `src/lib/build/chronicle.ts` reads it.
 */
export const collections = {
  chronicle: defineCollection({
    loader: chronicleIndexLoader(chronicleIndexPath()),
    schema: chronicleIndexSchema,
  }),
};
