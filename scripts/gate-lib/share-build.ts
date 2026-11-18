/**
 * Builds one share: the public site plus the shared item, with `CHRONICLE_AUDIENCE=share`, into
 * `<shares root>/<id>/site/`, and writes `<shares root>/<id>/media.json` next to it (outside the
 * folder the gate serves): the private media files this share may load. Everything the build prints is
 * kept back and shown only when it fails, with the id taken out: a build log must not hold one.
 */
import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chronicleIndexSchema } from "../../src/lib/schema.ts";
import { SHARE_ID_PATTERN } from "../../src/lib/shares.ts";
import type { ShareRecord } from "../../src/lib/shares.ts";
import { describeShare } from "./share-report.ts";
import { writePrivateFile } from "./users-store.ts";

const run = promisify(execFile);

/** The local places of the shares (the same for the live store and the dev one: ids never collide). */
export type SharePlaces = {
  /** The shares.json of this store. */
  sharesFile: string;
  /** `dist-shares/` (or `CHRONICLE_SHARES_DIST_DIR`): each share has a folder of its own in it. */
  distRoot: string;
};

export function sharePlaces(dev: boolean, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): SharePlaces {
  const staging = resolve(cwd, dev ? ".chronicle-private-dev" : env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private");
  return {
    sharesFile: join(staging, "shares.json"),
    distRoot: resolve(cwd, env["CHRONICLE_SHARES_DIST_DIR"]?.trim() || "dist-shares"),
  };
}

/** `<root>/<id>`, which holds `site/` and `media.json`. The id is checked: it becomes a path. */
function shareFolder(distRoot: string, id: string): string {
  if (!SHARE_ID_PATTERN.test(id)) throw new Error("Not a share id.");
  return join(distRoot, id);
}

/** Removes the build of a share (its whole folder). */
export async function removeShareBuild(distRoot: string, id: string): Promise<void> {
  await rm(shareFolder(distRoot, id), { recursive: true, force: true });
}

type Built = ReturnType<typeof describeShare>;

/**
 * @param extraEnv set by tests (the end-to-end preparation points the build at its own content and
 *   folders); on top of the environment of this process.
 */
export async function buildShare(
  record: ShareRecord,
  places: SharePlaces,
  extraEnv: NodeJS.ProcessEnv = {},
  cwd = process.cwd(),
): Promise<Built> {
  const env = { ...process.env, ...extraEnv };
  // The index the build will read: the same folder, from the same environment.
  const indexPath = join(resolve(cwd, env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle"), "index.json");
  const index = chronicleIndexSchema.parse(JSON.parse(await readFile(indexPath, "utf8")));
  // Before any build: the target must exist (the same function the build asks).
  const report = describeShare(index, record.kind, record.target);

  const folder = shareFolder(places.distRoot, record.id);
  await rm(folder, { recursive: true, force: true });
  const outDir = join(folder, "site");
  try {
    await run("pnpm", ["exec", "astro", "build"], {
      cwd,
      env: {
        ...env,
        CHRONICLE_AUDIENCE: "share",
        CHRONICLE_SHARE_ID: record.id,
        CHRONICLE_SHARES_FILE: places.sharesFile,
        CHRONICLE_SHARES_DIST_DIR: places.distRoot,
        CHRONICLE_DIST_DIR: outDir,
        CHRONICLE_CACHE_DIR: env["CHRONICLE_CACHE_DIR"] || join(cwd, "node_modules", ".astro-shares"),
        // Private media is the gate's to serve; nothing is linked into a share.
        CHRONICLE_LINK_MEDIA: "0",
      },
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    const output = error instanceof Error && "stdout" in error && "stderr" in error ? `${String(error.stdout)}\n${String(error.stderr)}` : String(error);
    const lines = output.split(record.id).join("<id>").trim().split("\n").slice(-25).join("\n");
    throw new Error(`The share's build failed:\n${lines}`);
  }
  await writePrivateFile(join(folder, "media.json"), `${JSON.stringify({ version: 1, files: report.privateMedia }, null, 2)}\n`);
  return report;
}
