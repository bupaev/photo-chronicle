/**
 * `pnpm run deploy`: builds the site and publishes it to the Hostinger shared host over FTPS with
 * lftp, in the order and with the deletion rules of docs/publishing.md. (`pnpm deploy` without `run`
 * is a built-in pnpm command; `pnpm ship` is the same thing.)
 *
 *     pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--delete-later]
 *
 * The steps are data (`deploy-lib/steps.ts`, unit-tested, with the rules about what may go where);
 * this file reads the disk, asks the Keychain for the password and runs the steps one by one.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseNoindex, parseSiteUrl } from "../src/lib/build/site-env.ts";
import { isActive } from "../src/lib/shares.ts";
import { sharePlaces } from "./gate-lib/share-build.ts";
import { readShares } from "./gate-lib/shares-store.ts";
import { parseDeployArgs } from "./deploy-lib/args.ts";
import type { DeployArgs } from "./deploy-lib/args.ts";
import { parseDeployConfig } from "./deploy-lib/config.ts";
import type { DeployConfig } from "./deploy-lib/config.ts";
import { readFtpPassword } from "./deploy-lib/keychain.ts";
import { RETENTION_DAYS, dueLater, emptyLater, mergeLater, parseLater, withoutPaths } from "./deploy-lib/later.ts";
import { FTP_ROOT_FAILED, describeOp, localPlaces, parseListing, redact, renderOp, renderScript, runLftp } from "./deploy-lib/lftp.ts";
import type { LocalPlaces } from "./deploy-lib/lftp.ts";
import { buildSteps, checkSteps, pruneShareOps } from "./deploy-lib/steps.ts";
import type { Op, PrivateFile, Step } from "./deploy-lib/steps.ts";
import { planPublish } from "./publish-lib/plan.ts";
import { currentTree, previousManifest, publishPlaces, readIndex, recordManifest } from "./publish-lib/tree.ts";

/** The build, in order; the first failure aborts. `check:leaks` sits between the public build and everything that is uploaded. */
const BUILD: readonly (readonly string[])[] = [["pipeline"], ["build"], ["check:leaks"], ["build:full"], ["build:shares"], ["gate:config"]];

const SECRET_FILES: readonly PrivateFile[] = ["config.php", "users.json", "shares.json", "gate.php"];

function runPnpm(args: readonly string[]): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn("pnpm", [...args], { stdio: "inherit" });
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`"pnpm ${args.join(" ")}" failed (exit ${code ?? "?"}); nothing was uploaded.`))));
  });
}

async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}

async function listDist(dist: string): Promise<{ dirs: string[]; files: string[] }> {
  const dirs: string[] = [];
  const files: string[] = [];
  for (const entry of await readdir(dist, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue; // `preview:local` links the media folder in
    if (entry.isDirectory()) dirs.push(entry.name);
    else if (entry.isFile()) files.push(entry.name);
  }
  return { dirs, files };
}

async function main(): Promise<number> {
  const args = parseDeployArgs(process.argv.slice(2));
  const config = parseDeployConfig(process.env);
  const offline = args.dryRun && !args.connect;
  const cwd = process.cwd();
  const siteUrl = parseSiteUrl(process.env["CHRONICLE_SITE_URL"]);
  const noindex = parseNoindex(process.env["CHRONICLE_NOINDEX"]);

  // Fail early, before a long build: the tool and the password must be there.
  let password = "";
  if (!offline) {
    try {
      execFileSync("lftp", ["--version"], { stdio: "ignore" });
    } catch {
      throw new Error("lftp is not installed (brew install lftp).");
    }
    password = await readFtpPassword(config.user);
  }
  console.log(`deploy: ${siteUrl}, noindex ${noindex ? "ON" : "off"}, to ${config.host} (FTPS, port 21)${args.dryRun ? ", DRY RUN" : ""}`);

  if (!args.skipBuild) {
    for (const command of BUILD) {
      console.log(`\n$ pnpm ${command.join(" ")}`);
      await runPnpm(command);
    }
  }

  const publish = publishPlaces();
  const shares = sharePlaces(false);
  const places = localPlaces(cwd, { dist: publish.dist, out: publish.out, distShares: shares.distRoot, staging: resolve(cwd, process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private") });

  // The plan: what to delete NOW (privacy) and later, from the last recorded manifest.
  const index = await readIndex(publish);
  if (index === null) throw new Error('No index: run "pnpm pipeline" first (or deploy without --skip-build).');
  const tree = await currentTree(publish).catch(() => null);
  if (tree === null) throw new Error('No public build in dist/: run "pnpm build" first (or deploy without --skip-build).');
  if (!(await isDirectory(places.distFull))) throw new Error('No dist-full/: run "pnpm build:full" first (or deploy without --skip-build).');
  const { manifest: previous, recorded } = await previousManifest(publish);
  const plan = planPublish(previous, tree, index);

  // Which shares are live, and that each has a build to upload.
  const now = new Date();
  const sharesFile = await readShares(shares.sharesFile);
  const live = sharesFile.shares.filter((share) => isActive(share, Math.floor(now.getTime() / 1000)));
  const missing = (await Promise.all(live.map(async (share) => ((await isDirectory(join(places.distShares, share.id, "site"))) ? null : share.id)))).filter((id) => id !== null);
  if (missing.length > 0) throw new Error(`${missing.length} live share(s) have no build in dist-shares/: run "pnpm build:shares" (or deploy without --skip-build).`);

  const privateFiles: PrivateFile[] = [];
  for (const name of SECRET_FILES) {
    if ((await stat(join(places.staging, name)).catch(() => null))?.isFile()) privateFiles.push(name);
  }

  // `--delete-later`: what an earlier run left waiting, once its retention period is over.
  const laterPath = join(publish.out, "deploy-later.json");
  const laterState = await readFile(laterPath, "utf8").then(parseLater, () => emptyLater());
  const deleteLater = args.deleteLater ? dueLater(laterState, tree, now) : [];

  const steps = buildSteps({
    config,
    dist: await listDist(places.dist),
    media: await isDirectory(places.media),
    mediaPrivate: await isDirectory(places.mediaPrivate),
    shareIds: live.map((share) => share.id),
    privateFiles,
    deleteNow: plan.deleteNow,
    deleteLater,
  });

  const shareIds = live.map((share) => share.id);
  const show = (text: string) => console.log(redact(text, { password, ...(args.verbose ? {} : { shareIds }) }));
  console.log(`\nplan: ${plan.upload.length} new or changed public file(s), ${plan.deleteNow.length} to delete now, ${plan.deleteLater.length} to delete later, ${live.length} live share(s), ${steps.length} steps`);
  if (!recorded) console.log("plan: no recorded manifest, so the remote is treated as unknown: nothing can be computed as a privacy deletion, and stale files in public media are never deleted. Pages and data are mirrored with deletion inside their own folders.");
  if (args.deleteLater) console.log(`plan: ${deleteLater.length} superseded asset(s) past the retention period, ${Object.keys(laterState.entries).length - deleteLater.length} still waiting`);

  const failures = await runSteps({ steps, config, places, args, password, show, shareIds, offline });
  if (failures > 0 || args.dryRun) {
    if (args.dryRun && failures === 0) console.log("\ndry run: nothing was changed, nothing was recorded.");
    return failures > 0 ? 1 : 0;
  }

  // Only after everything went through: remember this tree as the published one, and what now waits.
  await recordManifest(publish, tree);
  const waiting = withoutPaths(mergeLater(laterState, plan.deleteLater, tree, now), deleteLater);
  await mkdir(publish.out, { recursive: true });
  await writeFile(laterPath, `${JSON.stringify(waiting, null, 2)}\n`);
  console.log(`\ndeploy: done and recorded. ${Object.keys(waiting.entries).length} superseded asset(s) wait on the server (remove them after ${RETENTION_DAYS} days with --delete-later).`);
  return 0;
}

type RunInput = {
  steps: Step[];
  config: DeployConfig;
  places: LocalPlaces;
  args: DeployArgs;
  password: string;
  show: (text: string) => void;
  shareIds: readonly string[];
  offline: boolean;
};

/** Runs (or, on a dry run, describes) the steps in order; stops at the first failed step and returns the number of failures. */
async function runSteps({ steps, config, places, args, password, show, shareIds, offline }: RunInput): Promise<number> {
  const mode = { dryRun: args.dryRun, verbose: args.verbose };
  for (const [position, step] of steps.entries()) {
    const label = `[${position + 1}/${steps.length}] ${step.title}`;
    let ops: Op[] = step.ops;

    if (ops.some((op) => op.op === "prune-shares")) {
      if (offline) {
        console.log(`\n${label}`);
        for (const op of ops) show(`  would: ${describeOp(op)}`);
        continue;
      }
      ops = [];
      for (const op of step.ops) {
        if (op.op !== "prune-shares") {
          ops.push(op);
          continue;
        }
        const listing = await runLftp(renderScript(config, [`cls -1 "${config.privateDir}/shares"`]), password);
        // A folder that is not there yet is an empty list; anything else (a refused login, no network) is a failure.
        if (listing.code !== 0 && !/Access failed|No such file/.test(listing.stderr)) throw new Error(`Could not list the shares folder:\n${redact(listing.stderr, { password })}`);
        ops.push(...pruneShareOps(config, listing.code === 0 ? parseListing(listing.stdout) : [], op.keep));
      }
      const problems = checkSteps([{ ...step, ops }], config);
      if (problems.length > 0) throw new Error(`Refusing to deploy, the share cleanup breaks its own rules:\n  ${problems.join("\n  ")}`);
    }

    console.log(`\n${label}`);
    if (offline) {
      const removals = ops.filter((op) => op.op === "rm" && !op.recursive);
      if (!args.verbose && removals.length > 1) show(`  would: remove ${removals.length} file(s)`);
      for (const op of ops) if (args.verbose || !removals.includes(op)) show(`  would: ${describeOp(op)}`);
      continue;
    }

    // `--dry-run --connect`: lftp's own dry run for the mirrors (read-only); everything else is only described.
    const toRun = args.dryRun ? ops.filter((op) => op.op === "mirror") : ops;
    if (args.dryRun) for (const op of ops) if (op.op !== "mirror") show(`  would: ${describeOp(op)}`);
    if (toRun.length === 0) continue;
    if (args.verbose && !args.dryRun) for (const op of toRun) show(`  ${describeOp(op)}`);
    const result = await runLftp(renderScript(config, toRun.map((op) => renderOp(op, places, mode)), step.tolerateFailure === true || args.dryRun), password);
    for (const text of [result.stdout, result.stderr]) if (text.trim() !== "") show(text.trimEnd().split("\n").map((line) => `  ${line}`).join("\n"));
    // A step that may fail (chmod of a folder the gate has not made yet) only warns; not reaching the
    // FTP root is never tolerated.
    if (result.code !== 0 && step.tolerateFailure === true && result.code !== FTP_ROOT_FAILED && !args.dryRun) {
      show(`  (step ${position + 1} may fail; skipped)`);
      continue;
    }
    if (result.code !== 0) {
      console.error(redact(`deploy: step ${position + 1} failed (lftp exit ${result.code}). Nothing was recorded; it is safe to run the deploy again.${args.verbose ? "" : " --verbose shows more."}`, { shareIds, password }));
      return 1;
    }
  }
  return 0;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error)));
  return 1;
});
