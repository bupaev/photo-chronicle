/**
 * `pnpm publish:plan`: compares the public tree about to be published (`dist/` plus the public media
 * folder) with the manifest of the previous publication and writes three lists (docs/publishing.md):
 * what to upload, what to delete from the server NOW (a privacy change made it non-public) and what
 * may be deleted later. It uploads and deletes nothing itself.
 *
 *     pnpm publish:plan                       plan; writes .chronicle/publish-plan/
 *     pnpm publish:plan --record              after the upload: remember this tree as the published one
 *     pnpm publish:plan --rollback <manifest> check an archived manifest before restoring it
 *
 * Exit code 1 when the plan has deletions that must happen now, or when a rollback would restore a
 * path that is no longer public (so it cannot be missed in a script); 2 when it cannot run.
 */
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { emptyManifest, forbiddenInRollback, parseManifest, planPublish, renderScript } from "./publish-lib/plan.ts";
import type { Manifest } from "./publish-lib/plan.ts";

const out = resolve(process.env["CHRONICLE_OUT_DIR"]?.trim() || ".chronicle");
const dist = resolve(process.env["CHRONICLE_DIST_DIR"]?.trim() || "dist");
const manifestPath = join(out, "published-manifest.json");
const planDir = join(out, "publish-plan");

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

/** The public tree as the docroot will see it: dist/ (without a linked media) and `.chronicle/media` under `media/`. */
async function currentTree(): Promise<Manifest> {
  const files: Record<string, string> = {};
  for (const file of await walk(dist)) {
    files[file] = createHash("sha256").update(await readFile(join(dist, file))).digest("hex");
  }
  // Media names carry a hash of their bytes (immutable), so the size is the fingerprint.
  const mediaRoot = join(out, "media");
  for (const file of await walk(mediaRoot).catch(() => [])) {
    files[`media/${file}`] = `size:${(await lstat(join(mediaRoot, file))).size}`;
  }
  return { version: 1, recordedAt: new Date().toISOString(), files };
}

async function previous(): Promise<Manifest> {
  const text = await readFile(manifestPath, "utf8").catch(() => null);
  return text === null ? emptyManifest() : parseManifest(text);
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const raw = await readFile(join(out, "index.json"), "utf8").catch(() => null);
  if (raw === null) {
    console.error(`publish:plan: no index at ${join(out, "index.json")}; run "pnpm pipeline" first.`);
    return 2;
  }
  const index = chronicleIndexSchema.parse(JSON.parse(raw));
  const tree = await currentTree().catch(() => null);
  if (tree === null) {
    console.error(`publish:plan: no build at ${dist}; run "pnpm build" first.`);
    return 2;
  }

  const rollbackAt = args.indexOf("--rollback");
  if (rollbackAt !== -1) {
    const file = args[rollbackAt + 1];
    if (file === undefined) throw new Error("--rollback needs the archived manifest file.");
    const forbidden = forbiddenInRollback(parseManifest(await readFile(file, "utf8")), tree, index);
    if (forbidden.length === 0) {
      console.log("publish:plan: the rollback target restores nothing that is non-public now.");
      return 0;
    }
    console.error(`publish:plan: DO NOT restore these ${forbidden.length} path(s): they are not public any more.`);
    for (const path of forbidden) console.error(`  ${path}`);
    return 1;
  }

  if (args.includes("--record")) {
    const old = await readFile(manifestPath, "utf8").catch(() => null);
    if (old !== null) await copyFile(manifestPath, join(out, `published-manifest.${Date.now()}.json`));
    await writeFile(manifestPath, `${JSON.stringify(tree, null, 2)}\n`);
    console.log(`publish:plan: recorded ${Object.keys(tree.files).length} files as published (${manifestPath}).`);
    return 0;
  }

  const plan = planPublish(await previous(), tree, index);
  await mkdir(planDir, { recursive: true });
  const lines = (paths: readonly string[]) => (paths.length === 0 ? "" : `${paths.join("\n")}\n`);
  const media = plan.upload.filter((path) => path.startsWith("media/"));
  await Promise.all([
    writeFile(join(planDir, "upload.txt"), lines(plan.upload)),
    writeFile(join(planDir, "upload-media.txt"), lines(media.map((path) => path.slice("media/".length)))),
    writeFile(join(planDir, "upload-dist.txt"), lines(plan.upload.filter((path) => !path.startsWith("media/")))),
    writeFile(join(planDir, "delete-now.txt"), lines(plan.deleteNow)),
    writeFile(join(planDir, "delete-later.txt"), lines(plan.deleteLater)),
    writeFile(join(planDir, "publish.sh"), renderScript(plan), { mode: 0o700 }),
  ]);
  console.log(`publish:plan: ${plan.upload.length} to upload, ${plan.deleteNow.length} to delete NOW, ${plan.deleteLater.length} may be deleted later.`);
  console.log(`  lists and a dry-run script: ${planDir}`);
  if (plan.deleteNow.length > 0) {
    console.error("\nDELETE BEFORE ANYTHING ELSE (privacy or obsolete pages, the old content may still be public):");
    for (const path of plan.deleteNow.slice(0, 50)) console.error(`  ${path}`);
    if (plan.deleteNow.length > 50) console.error(`  ... and ${plan.deleteNow.length - 50} more (delete-now.txt)`);
    return 1;
  }
  return 0;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  return 2;
});
