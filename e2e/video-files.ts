import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mediaDiskPath } from "../src/lib/media-spec.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { E2E_ENV } from "./env.ts";
import type { FixturePhoto } from "./fixtures/content.ts";

/**
 * The rendition of a fixture clip as the pipeline made it (the pipeline output is the source of the
 * file name, which carries a content hash): the URL path of the site and the exact bytes on disk, for
 * the Range specs. Read when a spec starts, after `e2e/prepare.ts` has run.
 */
type ClipFile = { url: string; bytes: Buffer };

export function clipFile(clip: FixturePhoto): ClipFile {
  const index = chronicleIndexSchema.parse(JSON.parse(readFileSync(join(E2E_ENV.CHRONICLE_OUT_DIR, "index.json"), "utf8")));
  const record = index.photos.find((photo) => photo.id === clip.id);
  if (record?.kind !== "video") throw new Error(`the e2e index has no video ${clip.id}`);
  const source = record.video.sources[0];
  if (source === undefined) throw new Error(`video ${clip.id} has no rendition`);
  return { url: `/media/${source.path}`, bytes: readFileSync(join(E2E_ENV.CHRONICLE_OUT_DIR, mediaDiskPath(source.path))) };
}
