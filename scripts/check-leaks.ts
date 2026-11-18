/**
 * `pnpm check:leaks`: scans what a build would publish for anything private (see `leaks.ts` and
 * docs/access-control.md). Run it after `pnpm build`; the end-to-end preparation and CI do.
 *
 *     node scripts/check-leaks.ts [--verbose] [--skip-metadata]
 *
 * The `pnpm` script passes `.env` to it like the pipeline's: `CHRONICLE_OUT_DIR` (the index and the media folder),
 * `CHRONICLE_CONTENT_DIR` (for `people.yaml`) and `CHRONICLE_DIST_DIR` (default `dist`).
 * Exit code 1 when something leaks, 2 when it cannot run.
 */
import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { publicAuthorAttributions } from "../src/i18n/en.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { loadPeople } from "../pipeline/people.ts";
import { ExifTool } from "exiftool-vendored";
import { describe, buildNeedles, findMediaLeaks, isExpectedDistFile, isGateFile, isShareBuildPath, isTextFile, metadataTags, scanGate, scanShareIds, scanText, shareIdsIn } from "./leaks.ts";
import type { Leak } from "./leaks.ts";

const verbose = process.argv.includes("--verbose");
/** Skips the metadata read of every media file (slow on a large library); the rest is checked as always. */
const skipMetadata = process.argv.includes("--skip-metadata");

type Walked = { files: string[]; problems: Leak[] };

/**
 * Every regular file below `root`, relative to it. A symbolic link or a file that is not a regular
 * file (a socket, a pipe, a device) is a finding, not a file: nothing the site publishes is either,
 * and a link is how a file from somewhere else ends up in an upload. `allowedLink` is the one link a
 * build may contain (`preview:local` links `dist/media` to the pipeline's media folder).
 */
async function walk(root: string, label: string, allowedLink?: (relative: string) => Promise<boolean>, prefix = ""): Promise<Walked> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const result: Walked = { files: [], problems: [] };
  for (const entry of entries) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      if (!(await allowedLink?.(relative))) result.problems.push({ kind: "symlink", file: `${label}/${relative}`, needle: relative });
    } else if (entry.isDirectory()) {
      const inner = await walk(root, label, allowedLink, relative);
      result.files.push(...inner.files);
      result.problems.push(...inner.problems);
    } else if (entry.isFile()) {
      result.files.push(relative);
    } else {
      result.problems.push({ kind: "file-type", file: `${label}/${relative}`, needle: relative });
    }
  }
  return result;
}

/** The share ids of the stores a share can be in: the live one, and the dev gate's. */
async function readShareIds(): Promise<string[]> {
  const stores = [
    join(process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private", "shares.json"),
    join(".chronicle-private-dev", "shares.json"),
  ];
  const texts = await Promise.all(stores.map((store) => readFile(resolve(store), "utf8").catch(() => "")));
  return [...new Set(texts.flatMap(shareIdsIn))];
}

/**
 * The fingerprints (SHA-256) of every page of every share build. A page of a share build carries
 * `noindex` and, usually, the shared item's own content, so it is never byte for byte a page of the
 * public build: one of them in `dist/` came from `dist-shares/`.
 */
async function sharePageHashes(root: string): Promise<Set<string>> {
  const hashes = new Set<string>();
  const folders = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const site = join(root, folder.name, "site");
    const walked = await walk(site, "share").catch(() => ({ files: [] as string[], problems: [] }));
    for (const file of walked.files.filter((name) => name.endsWith(".html"))) {
      hashes.add(createHash("sha256").update(await readFile(join(site, file))).digest("hex"));
    }
  }
  return hashes;
}

/** The ExifTool metadata groups of public media files: none may be there (see `metadataTags`). */
async function findMetadata(root: string, files: readonly string[], label: string): Promise<Leak[]> {
  if (files.length === 0) return [];
  const exiftool = new ExifTool({ taskTimeoutMillis: 60_000 });
  const leaks: Leak[] = [];
  try {
    for (let from = 0; from < files.length; from += 32) {
      const batch = files.slice(from, from + 32);
      const records = await Promise.all(batch.map((file) => exiftool.readRaw(join(root, file), ["-G1", "-s", "-a"])));
      records.forEach((record, index) => {
        const tags = metadataTags({ ...record });
        const file = batch[index];
        if (tags.length > 0 && file !== undefined) {
          leaks.push({ kind: "media-metadata", file: `${label}/${file}`, needle: tags.slice(0, 3).join(", ") });
        }
      });
    }
  } finally {
    await exiftool.end();
  }
  return leaks;
}

async function main(): Promise<number> {
  const dist = resolve(process.env["CHRONICLE_DIST_DIR"]?.trim() || "dist");
  const out = resolve(process.env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle");
  const content = process.env["CHRONICLE_CONTENT_DIR"]?.trim();

  const raw = await readFile(join(out, "index.json"), "utf8").catch(() => null);
  if (raw === null) {
    console.error(`check:leaks: no index at ${join(out, "index.json")}; run "pnpm pipeline" first.`);
    return 2;
  }
  const index = chronicleIndexSchema.parse(JSON.parse(raw));
  const registry = content ? await loadPeople(join(resolve(content), "people.yaml")) : undefined;
  const needles = buildNeedles(index, registry?.entries.map((entry) => entry.name), publicAuthorAttributions);

  const mediaDir = join(out, "media");
  // `pnpm preview:local` links dist/media to the pipeline's media folder; that one link is expected.
  const isMediaLink = async (relative: string): Promise<boolean> =>
    relative === "media" && (await realpath(join(dist, "media")).catch(() => "")) === (await realpath(mediaDir).catch(() => null));
  const walkedDist = await walk(dist, "dist", isMediaLink).catch(() => null);
  const distFiles = walkedDist?.files ?? null;
  if (walkedDist === null || distFiles === null) {
    console.error(`check:leaks: no build at ${dist}; run "pnpm build" first.`);
    return 2;
  }

  // The keys of this installation: not even a copy of one may be in the public site.
  const secrets = [process.env["CHRONICLE_SECRET"], process.env["CHRONICLE_SESSION_SECRET"]].flatMap((value) =>
    value?.trim() ? [value.trim()] : [],
  );

  // Share links: the ids of the real and the dev store, and the pages of the share builds.
  const shareIds = await readShareIds();
  const sharePages = await sharePageHashes(resolve(process.env["CHRONICLE_SHARES_DIST_DIR"]?.trim() || "dist-shares"));

  const leaks: Leak[] = [...walkedDist.problems];
  let scanned = 0;
  for (const file of distFiles) {
    if (isShareBuildPath(file)) leaks.push({ kind: "share-build", file, needle: file });
    leaks.push(...scanShareIds(file, undefined, shareIds));
    if (file.endsWith(".html") && sharePages.has(createHash("sha256").update(await readFile(join(dist, file))).digest("hex"))) {
      leaks.push({ kind: "share-build", file, needle: "a page of a share build" });
    }
    if (file.split("/").includes("media-private")) {
      leaks.push({ kind: "private-root", file, needle: "media-private" });
      continue;
    }
    if (isGateFile(file)) {
      leaks.push({ kind: "gate-code", file, needle: file });
      continue;
    }
    if (!isExpectedDistFile(file)) {
      leaks.push({ kind: "unexpected-file", file, needle: file });
      continue;
    }
    if (!isTextFile(file)) continue;
    scanned += 1;
    const text = await readFile(join(dist, file), "utf8");
    leaks.push(...scanText(file, text, needles), ...scanGate(file, text, secrets), ...scanShareIds(file, text, shareIds));
  }

  // The media folder that gets uploaded: the pipeline's, and dist/media when it is a real folder.
  const media = await walk(mediaDir, "media").catch(() => ({ files: [], problems: [] }) as Walked);
  leaks.push(...media.problems, ...findMediaLeaks(media.files, index, "media"));
  // Every media file that is published carries no EXIF, XMP, IPTC or GPS data.
  if (!skipMetadata) leaks.push(...(await findMetadata(mediaDir, media.files, "media")));
  const distMedia = join(dist, "media");
  if ((await lstat(distMedia).catch(() => null))?.isDirectory()) {
    const inDist = await walk(distMedia, "dist/media");
    leaks.push(...inDist.problems, ...findMediaLeaks(inDist.files, index, "dist/media"), ...(skipMetadata ? [] : await findMetadata(distMedia, inDist.files, "dist/media")));
  }

  const hidden = index.photos.filter((photo) => photo.visibility !== "public").length;
  if (leaks.length === 0) {
    console.log(
      `check:leaks: ${scanned} files scanned for ${hidden} non-public photos, ${index.people.length} people, ${needles.slugs.size} unlisted sections and ${shareIds.length} share link${shareIds.length === 1 ? "" : "s"}: nothing leaks.`,
    );
    return 0;
  }
  console.error(`check:leaks: ${leaks.length} leak(s) in ${dist}${verbose ? "" : " (names and ids masked; --verbose shows them)"}`);
  for (const leak of leaks) console.error(`  ${describe(leak, verbose)}`);
  return 1;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error);
  return 2;
});
