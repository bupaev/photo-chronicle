/**
 * Builds one share: the public site plus the shared item, with `CHRONICLE_AUDIENCE=share`, into
 * `<shares root>/<id>/site/`, and writes `<shares root>/<id>/media.json` next to it (outside the
 * folder the gate serves): the private media files this share may load, and the hash of the index it was built from
 * (`pnpm deploy` refuses a build that is not from the current index). Everything the build prints is
 * kept back and shown only when it fails, with the id taken out: a build log must not hold one.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chronicleIndexSchema } from "../../src/lib/schema.ts";
import { SHARE_ID_PATTERN, serializeShares } from "../../src/lib/shares.ts";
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

/** What a share build was made from: the hash of the `index.json` it read (`media.json` carries it as `indexHash`). */
export function indexFingerprint(indexText: string): string {
  return createHash("sha256").update(indexText).digest("hex");
}

/**
 * Why a share build must not be deployed, or null when it was made from `fingerprint`'s index. A build made
 * before this check existed has no hash and counts as stale: rebuild it once with `pnpm build:shares`.
 */
export function staleShareBuild(mediaJson: string | null, fingerprint: string): string | null {
  if (mediaJson === null) return "has no media.json";
  try {
    const data: unknown = JSON.parse(mediaJson);
    const hash = typeof data === "object" && data !== null && "indexHash" in data ? data.indexHash : undefined;
    return hash === fingerprint ? null : "was built from another state of the index";
  } catch {
    return "has a media.json that cannot be read";
  }
}

/** `<root>/<id>`, which holds `site/` and `media.json`. The id is checked: it becomes a path. */
function shareFolder(distRoot: string, id: string): string {
  if (!SHARE_ID_PATTERN.test(id)) throw new Error("Not a share id.");
  return join(distRoot, id);
}

/** Removes the build of a share (its whole folder). */
export async function removeShareBuild(distRoot: string, id: string): Promise<void> {
  const folder = shareFolder(distRoot, id);
  for (const path of [folder, `${folder}.staging`, `${folder}.old`]) await rm(path, { recursive: true, force: true });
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
  const indexText = await readFile(indexPath, "utf8");
  const index = chronicleIndexSchema.parse(JSON.parse(indexText));
  // Before any build: the target must exist (the same function the build asks).
  let report: Built;
  try {
    report = describeShare(index, record.kind, record.target);
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)} If the ${record.kind} is gone for good (or unlisted on purpose), end the share: "pnpm share list" shows it, "pnpm share revoke <share id>" removes it.`);
  }

  // Built into a staging folder, from a one-record store of its own, and swapped in only when everything
  // worked: a failed build (or a failed `extend`) leaves the share's current build, and the real store, as
  // they were. The record is not in `shares.json` yet when `add` builds, which is why the build gets its own.
  const folder = shareFolder(places.distRoot, record.id);
  const staging = `${folder}.staging`;
  const old = `${folder}.old`;
  const stagingStore = `${folder}.staging.json`;
  await rm(staging, { recursive: true, force: true });
  await writePrivateFile(stagingStore, serializeShares({ version: 1, shares: [record] }));
  try {
    await run("pnpm", ["exec", "astro", "build"], {
      cwd,
      env: {
        ...env,
        CHRONICLE_AUDIENCE: "share",
        CHRONICLE_SHARE_ID: record.id,
        CHRONICLE_SHARES_FILE: stagingStore,
        CHRONICLE_SHARES_DIST_DIR: places.distRoot,
        CHRONICLE_DIST_DIR: join(staging, "site"),
        CHRONICLE_CACHE_DIR: env["CHRONICLE_CACHE_DIR"] || join(cwd, "node_modules", ".astro-shares"),
        // Private media is the gate's to serve; nothing is linked into a share.
        CHRONICLE_LINK_MEDIA: "0",
      },
      maxBuffer: 64 * 1024 * 1024,
    });
    await writePrivateFile(join(staging, "media.json"), `${JSON.stringify({ version: 1, indexHash: indexFingerprint(indexText), files: report.privateMedia }, null, 2)}\n`);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    const output = error instanceof Error && "stdout" in error && "stderr" in error ? `${String(error.stdout)}\n${String(error.stderr)}` : String(error);
    const lines = output.split(record.id).join("<id>").trim().split("\n").slice(-25).join("\n");
    throw new Error(`The share's build failed (the previous build, if any, is unchanged):\n${lines}`);
  } finally {
    await rm(stagingStore, { force: true });
  }
  // The swap: the old build aside, the new one in, the old one gone.
  await rm(old, { recursive: true, force: true });
  await rename(folder, old).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  await rename(staging, folder);
  await rm(old, { recursive: true, force: true });
  return report;
}
