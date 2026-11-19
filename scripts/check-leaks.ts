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
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { publicAuthorAttributions } from "../src/i18n/en.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { loadPeople } from "../pipeline/people.ts";
import { ExifTool } from "exiftool-vendored";
import { describe, buildNeedles, findMediaLeaks, isExpectedDistFile, isGateFile, isShareBuildPath, isTextFile, mediaMetadataProblems, redactShareIds, scanGate, scanShareIds, scanText, SHARE_BUILD_MARKER, shareIdsIn } from "./leaks.ts";
import type { Leak } from "./leaks.ts";
import { sharePlaces } from "./gate-lib/share-build.ts";
import { scanShareBuilds } from "./gate-lib/share-scan.ts";
import { readShares } from "./gate-lib/shares-store.ts";
import type { ShareRecord } from "../src/lib/shares.ts";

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
  const named = process.env["CHRONICLE_SHARES_FILE"]?.trim();
  const stores = [
    join(process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private", "shares.json"),
    join(".chronicle-private-dev", "shares.json"),
    // The store a share build was told to use (`pnpm share` sets it; the end-to-end run has its own).
    ...(named ? [named] : []),
  ];
  const texts = await Promise.all(stores.map((store) => readFile(resolve(store), "utf8").catch(() => "")));
  return [...new Set(texts.flatMap(shareIdsIn))];
}

/** The records of the live and the dev store (the dev gate's shares are built into the same folder). */
async function readShareRecords(): Promise<ShareRecord[]> {
  const records: ShareRecord[] = [];
  for (const dev of [false, true]) records.push(...(await readShares(sharePlaces(dev).sharesFile).catch(() => ({ shares: [] as ShareRecord[] }))).shares);
  return records;
}

/** The ExifTool metadata of public media files: none may be there (see `mediaMetadataProblems`: none, except the date and credit of a photo's download; MP4s have their own rules). */
async function findMetadata(root: string, files: readonly string[], label: string): Promise<Leak[]> {
  if (files.length === 0) return [];
  const exiftool = new ExifTool({ taskTimeoutMillis: 60_000 });
  const leaks: Leak[] = [];
  try {
    for (let from = 0; from < files.length; from += 32) {
      const batch = files.slice(from, from + 32);
      // `-ee` reads timed metadata too (a GPS track of an MP4); every group, duplicates included.
      const records = await Promise.all(batch.map((file) => exiftool.readRaw(join(root, file), ["-G1", "-s", "-a", "-ee"])));
      records.forEach((record, index) => {
        const file = batch[index];
        const tags = file === undefined ? [] : mediaMetadataProblems(file, { ...record });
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

  const leaks: Leak[] = [...walkedDist.problems];
  let scanned = 0;
  for (const file of distFiles) {
    if (isShareBuildPath(file)) leaks.push({ kind: "share-build", file, needle: file });
    leaks.push(...scanShareIds(file, undefined, shareIds));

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
    if (text.includes(SHARE_BUILD_MARKER)) leaks.push({ kind: "share-build", file, needle: "a page of a share build" });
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

  // The share builds: the same scan, with the shared item's own photos allowed.
  const shareScan = await scanShareBuilds(index, needles, await readShareRecords(), sharePlaces(false).distRoot, shareIds);
  leaks.push(...shareScan.leaks);
  scanned += shareScan.scanned;

  const hidden = index.photos.filter((photo) => photo.visibility !== "public").length;
  if (leaks.length === 0) {
    console.log(
      `check:leaks: ${scanned} files scanned for ${hidden} non-public photos, ${index.people.length} people, ${needles.slugs.size} unlisted sections and ${shareIds.length} share link${shareIds.length === 1 ? "" : "s"} (${shareScan.builds} share build${shareScan.builds === 1 ? "" : "s"} included): nothing leaks.`,
    );
    return 0;
  }
  console.error(`check:leaks: ${leaks.length} leak(s) in ${dist}${verbose ? "" : " (names and ids masked; --verbose shows them)"}`);
  // No line of the report repeats a share id, a file name included, and --verbose does not change that.
  for (const leak of leaks) console.error(`  ${redactShareIds(describe(leak, verbose), shareIds)}`);
  return 1;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error);
  return 2;
});
