import { existsSync } from "node:fs";
import { relative } from "node:path";
import { defineCollection } from "astro:content";
import { file } from "astro/loaders";
import { chronicleIndexPath } from "@/lib/build/chronicle-paths";
import { chronicleIndexSchema } from "@/lib/schema";

const indexPath = chronicleIndexPath();
if (!existsSync(indexPath)) {
  throw new Error(`Photo index not found at ${indexPath}. Run "pnpm pipeline" first.`);
}

/**
 * The whole index is one entry: it is parsed once and validated once, by the collection `schema`
 * (every field and every cross-reference), and a failure there fails the build. Astro's `file()`
 * loader logs and swallows errors of its parser, so the parser only wraps the parsed JSON; a
 * file that cannot be read leaves the collection empty, which `src/lib/build/chronicle.ts`
 * reports. The loader watches the file, so `astro dev` reloads when the pipeline rewrites it.
 */
const INDEX_ENTRY_ID = "index";

const loaderPath = relative(process.cwd(), indexPath);

export const collections = {
  chronicle: defineCollection({
    loader: file(loaderPath, {
      parser: (text) => ({ [INDEX_ENTRY_ID]: JSON.parse(text) }),
    }),
    schema: chronicleIndexSchema,
  }),
};
