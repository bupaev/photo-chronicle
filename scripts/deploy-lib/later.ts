/**
 * "May be deleted later" (docs/publishing.md): superseded immutable assets (`_astro/*`, older
 * encodings of a photo that is still published) stay on the server for a retention period because
 * old pages and open tabs still name them. `pnpm deploy` remembers them after each successful run;
 * a later run with `--delete-later` removes the ones that are past the period and still unused.
 * Pure; `scripts/deploy.ts` reads and writes the file (`.chronicle/deploy-later.json`).
 */
import { MEDIA_FILE_TAIL } from "../../src/lib/media-spec.ts";
import type { Manifest } from "../publish-lib/plan.ts";

type LaterState = {
  version: 1;
  /** Path (relative to the docroot, or `media-private/...` to the private folder) to the ISO time at which it was first recorded. */
  entries: Record<string, string>;
};

export const RETENTION_DAYS = 7;

/** Only immutable assets can ever wait (`media-private/<rel>` is relative to the private folder, the rest to the docroot); anything else would have been a privacy deletion. */
const WAITABLE = new RegExp(String.raw`^(?:(?:media|_astro)\/[^\0\r\n"\\]+|media-private\/\d{4}\/(?!\.)[^/\0\r\n"\\]+${MEDIA_FILE_TAIL})$`);

export function emptyLater(): LaterState {
  return { version: 1, entries: {} };
}

export function parseLater(text: string): LaterState {
  const data: unknown = JSON.parse(text);
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (!record(data) || data["version"] !== 1 || !record(data["entries"])) throw new Error("Not a deploy-later file (version 1).");
  const entries: Record<string, string> = {};
  for (const [path, since] of Object.entries(data["entries"])) {
    if (typeof since !== "string" || Number.isNaN(Date.parse(since)) || !WAITABLE.test(path)) {
      throw new Error("The deploy-later file has an entry that is not a waiting asset; delete the file to start over.");
    }
    entries[path] = since;
  }
  return { version: 1, entries };
}

/** The state after a successful deploy: the new waiting paths added (an older entry keeps its date), the ones back in the tree dropped. */
export function mergeLater(state: LaterState, waiting: readonly string[], tree: Manifest, now: Date): LaterState {
  const entries: Record<string, string> = {};
  for (const [path, since] of Object.entries(state.entries)) {
    if (!(path in tree.files)) entries[path] = since;
  }
  for (const path of waiting) {
    if (WAITABLE.test(path) && !(path in tree.files) && !(path in entries)) entries[path] = now.toISOString();
  }
  return { version: 1, entries };
}

/** The paths to remove now: recorded at least `RETENTION_DAYS` ago and not part of the tree about to be published. */
export function dueLater(state: LaterState, tree: Manifest, now: Date): string[] {
  const limit = now.getTime() - RETENTION_DAYS * 86_400_000;
  return Object.entries(state.entries)
    .filter(([path, since]) => Date.parse(since) <= limit && !(path in tree.files))
    .map(([path]) => path)
    .sort();
}

export function withoutPaths(state: LaterState, removed: readonly string[]): LaterState {
  const gone = new Set(removed);
  return { version: 1, entries: Object.fromEntries(Object.entries(state.entries).filter(([path]) => !gone.has(path))) };
}
