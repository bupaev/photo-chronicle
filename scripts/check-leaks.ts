/**
 * `pnpm check:leaks`: scans what a build would publish for anything private (see `leaks.ts` and
 * docs/access-control.md). Run it after `pnpm build`; the end-to-end preparation and CI do.
 *
 *     node scripts/check-leaks.ts [--verbose]
 *
 * The `pnpm` script passes `.env` to it like the pipeline's: `CHRONICLE_OUT_DIR` (the index and the media folder),
 * `CHRONICLE_CONTENT_DIR` (for `people.yaml`) and `CHRONICLE_DIST_DIR` (default `dist`).
 * Exit code 1 when something leaks, 2 when it cannot run.
 */
import { lstat, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { en } from "../src/i18n/en.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { loadPeople } from "../pipeline/people.ts";
import { describe, findMediaLeaks, buildNeedles, isGateFile, isTextFile, scanGate, scanText } from "./leaks.ts";
import type { Leak } from "./leaks.ts";

const verbose = process.argv.includes("--verbose");

/** Every string of the UI dictionary, nested at any depth. */
function dictionaryStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(dictionaryStrings);
}

async function walk(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) continue; // `preview:local` links the media folder in
    if (entry.isDirectory()) files.push(...(await walk(root, relative)));
    else files.push(relative);
  }
  return files;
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
  const needles = buildNeedles(index, registry?.entries.map((entry) => entry.name), dictionaryStrings(en));

  const distFiles = await walk(dist).catch(() => null);
  if (distFiles === null) {
    console.error(`check:leaks: no build at ${dist}; run "pnpm build" first.`);
    return 2;
  }

  // The keys of this installation: not even a copy of one may be in the public site.
  const secrets = [process.env["CHRONICLE_SECRET"], process.env["CHRONICLE_SESSION_SECRET"]].flatMap((value) =>
    value?.trim() ? [value.trim()] : [],
  );

  const leaks: Leak[] = [];
  let scanned = 0;
  for (const file of distFiles) {
    if (file.split("/").includes("media-private")) {
      leaks.push({ kind: "private-root", file, needle: "media-private" });
      continue;
    }
    if (isGateFile(file)) {
      leaks.push({ kind: "gate-code", file, needle: file });
      continue;
    }
    if (!isTextFile(file)) continue;
    scanned += 1;
    const text = await readFile(join(dist, file), "utf8");
    leaks.push(...scanText(file, text, needles), ...scanGate(file, text, secrets));
  }

  // The media folder that gets uploaded: the pipeline's, and dist/media when it is a real folder.
  leaks.push(...findMediaLeaks(await walk(join(out, "media")).catch(() => []), index, "media"));
  const distMedia = join(dist, "media");
  if ((await lstat(distMedia).catch(() => null))?.isDirectory()) {
    leaks.push(...findMediaLeaks(await walk(distMedia), index, "dist/media"));
  }

  const hidden = index.photos.filter((photo) => photo.visibility !== "public").length;
  if (leaks.length === 0) {
    console.log(
      `check:leaks: ${scanned} files scanned for ${hidden} non-public photos, ${index.people.length} people and ${needles.slugs.size} unlisted sections: nothing leaks.`,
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
