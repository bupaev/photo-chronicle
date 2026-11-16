import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Loader, LoaderContext } from "astro/loaders";

const ENTRY_ID = "index";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Content loader for the pipeline's `index.json`: the whole index is one entry, parsed once and
 * validated by the collection `schema` (so a bad field or cross-reference fails the build).
 * Unlike Astro's `file()` loader, a file that cannot be read or parsed fails the build too
 * instead of leaving the previous data in place. In `astro dev` the file is watched and
 * reloaded; a bad reload is logged and the previous data stays.
 */
export function chronicleIndexLoader(path: string): Loader {
  async function sync({ store, parseData }: LoaderContext): Promise<void> {
    const data: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!isRecord(data)) throw new Error(`${path} must contain a JSON object`);
    const parsed = await parseData({ id: ENTRY_ID, data });
    store.clear();
    store.set({ id: ENTRY_ID, data: parsed });
  }

  return {
    name: "chronicle-index",
    load: async (context) => {
      if (!existsSync(path)) {
        throw new Error(`Photo index not found at ${path}. Run "pnpm pipeline" first.`);
      }
      await sync(context);
      const { watcher, logger } = context;
      watcher?.add(path);
      watcher?.on("change", (changed) => {
        if (changed !== path) return;
        logger.info("Reloading the photo index");
        sync(context).catch((error: unknown) => {
          logger.error(error instanceof Error ? error.message : String(error));
        });
      });
    },
  };
}
