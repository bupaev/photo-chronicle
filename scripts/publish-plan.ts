/**
 * `pnpm publish:plan`: compares the public tree about to be published (`dist/` plus the public media
 * folder) with the manifest of the previous publication and writes three lists (docs/publishing.md):
 * what to upload, what to delete from the server NOW (a privacy change made it non-public) and what
 * may be deleted later. It uploads and deletes nothing itself.
 *
 *     pnpm publish:plan                       plan; writes .chronicle/publish-plan/
 *     pnpm publish:plan --record              after the upload: remember this tree as the published one
 *     pnpm publish:plan --rollback <manifest> check an archived manifest: refused when it holds anything not public now
 *
 * Exit code 1 when the plan has deletions that must happen now, or when a rollback would restore a
 * path that is no longer public (so it cannot be missed in a script); 2 when it cannot run.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { forbiddenInRollback, parseManifest, planPublish, renderScript } from "./publish-lib/plan.ts";
import { currentTree, migrateLegacyState, previousManifest, publishPlaces, readIndex, recordManifest } from "./publish-lib/tree.ts";

const places = publishPlaces();
const { out, dist, manifestPath } = places;
const planDir = join(out, "publish-plan");

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const index = await readIndex(places);
  if (index === null) {
    console.error(`publish:plan: no index at ${join(out, "index.json")}; run "pnpm pipeline" first.`);
    return 2;
  }
  const tree = await currentTree(places).catch(() => null);
  if (tree === null) {
    console.error(`publish:plan: no build at ${dist}; run "pnpm build" first.`);
    return 2;
  }

  await migrateLegacyState(places);
  const rollbackAt = args.indexOf("--rollback");
  if (rollbackAt !== -1) {
    const file = args[rollbackAt + 1];
    if (file === undefined) throw new Error("--rollback needs the archived manifest file.");
    const forbidden = forbiddenInRollback(parseManifest(await readFile(file, "utf8")), tree, index);
    if (forbidden.length === 0) {
      console.log("publish:plan: the archived state has no photo or collection that is not public now.");
      console.log('Restore the archived dist/ into a folder of its own and run "CHRONICLE_DIST_DIR=<that folder> pnpm check:leaks" before uploading any of it.');
      return 0;
    }
    // A file-copy rollback is refused outright: the archived index pages, data files, neighbouring photo pages
    // and the sitemap still carry the metadata, the place and the hash of every photo that is not public now.
    console.error(`publish:plan: ROLLBACK REFUSED. The archived state has ${forbidden.length} path(s) that are not public any more (photos or collections made private, unlisted or removed since).`);
    console.error("Its shared pages and data files (index, search, map, timeline, neighbouring photos, sitemap) still describe them, so copying the archived files back would disclose them again.");
    console.error('Rebuild instead: "pnpm pipeline && pnpm build && pnpm check:leaks" from the content as it is now (after reverting the content change you want to undo), then publish that as a new state.');
    for (const path of forbidden.slice(0, 20)) console.error(`  ${path}`);
    if (forbidden.length > 20) console.error(`  ... and ${forbidden.length - 20} more`);
    return 1;
  }

  if (args.includes("--record")) {
    await recordManifest(places, tree);
    console.log(`publish:plan: recorded ${Object.keys(tree.files).length} files as published (${manifestPath}).`);
    return 0;
  }

  const plan = planPublish((await previousManifest(places)).manifest, tree, index);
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
