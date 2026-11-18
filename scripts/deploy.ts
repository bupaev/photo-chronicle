/**
 * `pnpm run deploy`: builds the site and publishes it to the Hostinger shared host over FTPS with
 * lftp, in the order and with the deletion rules of docs/publishing.md. (`pnpm deploy` without `run`
 * is a built-in pnpm command; `pnpm ship` is the same thing.)
 *
 *     pnpm run deploy [--skip-build] [--dry-run [--connect]] [--verbose] [--keep-later] [--force-login] [--check]
 *
 * The steps are data (`deploy-lib/steps.ts`, unit-tested, with the rules about what may go where);
 * this file reads the disk, asks the Keychain for the password and runs the steps one by one, all in ONE
 * lftp process with ONE login (`deploy-lib/lftp.ts`): the host's firewall counts logins and connections.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { noindexDeployment, siteUrl as readSiteUrl } from "../src/lib/build/site-env.ts";
import { isActive } from "../src/lib/shares.ts";
import { indexFingerprint, sharePlaces, staleShareBuild } from "./gate-lib/share-build.ts";
import { readShares } from "./gate-lib/shares-store.ts";
import { parseDeployArgs } from "./deploy-lib/args.ts";
import type { DeployArgs } from "./deploy-lib/args.ts";
import { parseDeployConfig } from "./deploy-lib/config.ts";
import type { DeployConfig } from "./deploy-lib/config.ts";
import { readFtpPassword } from "./deploy-lib/keychain.ts";
import { RETENTION_DAYS, dueLater, emptyLater, mergeLater, parseLater, reclassifyLater, withoutPaths } from "./deploy-lib/later.ts";
import { describeOp, localPlaces, parseListing, redact, renderOp, startLftp } from "./deploy-lib/lftp.ts";
import type { LftpSession, LocalPlaces } from "./deploy-lib/lftp.ts";
import { AUTH_FAILURE_FILE, authFailureMessage, authFailureRecord, cooldownMessage, parseAuthFailure } from "./deploy-lib/auth-guard.ts";
import { buildSteps, checkSteps, pruneShareOps } from "./deploy-lib/steps.ts";
import type { Op, PrivateFile, Step } from "./deploy-lib/steps.ts";
import { publicAuthorAttributions } from "../src/i18n/en.ts";
import { loadPeople } from "../pipeline/people.ts";
import { buildNeedles, describe as describeLeak, redactShareIds } from "./leaks.ts";
import { scanShareBuilds } from "./gate-lib/share-scan.ts";
import { dirtyTree } from "./deploy-lib/git-state.ts";
import type { DeployRecord } from "./deploy-lib/git-state.ts";
import { requireProductionEnv } from "./deploy-lib/production-env.ts";
import { checkBuildMatchesEnv } from "./deploy-lib/build-check.ts";
import { missingPublicMedia, planMedia } from "./deploy-lib/media.ts";
import { planPublish } from "./publish-lib/plan.ts";
import { readIfExists } from "./publish-lib/tree.ts";
import { currentPrivateMedia, currentTree, migrateLegacyState, previousManifest, publishPlaces, readIndex, readPrivateRecord, recordManifest, recordPrivate } from "./publish-lib/tree.ts";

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
  requireProductionEnv(); // the live site's settings are loaded on top of .env by the script; without the file there is no site to deploy
  const config = parseDeployConfig(process.env);
  const offline = args.dryRun && !args.connect;
  const cwd = process.cwd();
  const siteUrl = readSiteUrl();
  const noindex = noindexDeployment();

  // Only committed code goes up: the hash that is recorded must name the code that made the site.
  const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = dirtyTree(execFileSync("git", ["status", "--porcelain", "--ignored=no"], { encoding: "utf8" }));
  if (dirty.length > 0) {
    const list = dirty.slice(0, 10).map((line) => `  ${line}`).join("\n");
    const message = `the git tree is not clean (${dirty.length} change(s)); commit first, then deploy:\n${list}${dirty.length > 10 ? "\n  ..." : ""}`;
    if (!args.dryRun) throw new Error(`Refusing to deploy: ${message}`);
    console.log(`deploy: WARNING (dry run only): ${message}`);
  }

  // A login that was refused a moment ago is not tried again blindly: the host's firewall blocks an IP after a few.
  const publish = publishPlaces();
  if (!offline) {
    const blocked = cooldownMessage(parseAuthFailure(await readIfExists(join(publish.stateDir, AUTH_FAILURE_FILE))), new Date(), args.forceLogin, config.user);
    if (blocked !== null) throw new Error(blocked);
  }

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
  console.log(`deploy: commit ${commit}${dirty.length > 0 ? " (dirty)" : ""}, ${siteUrl}, noindex ${noindex ? "ON" : "off"}, to ${config.host} (FTPS, port 21)${args.dryRun ? ", DRY RUN" : ""}`);

  if (!args.skipBuild) {
    for (const command of BUILD) {
      console.log(`\n$ pnpm ${command.join(" ")}`);
      await runPnpm(command);
    }
  }

  if (await migrateLegacyState(publish)) console.log(`deploy: moved the earlier deploy state from ${publish.legacyDir} to ${publish.stateDir} (it is kept per target now).`);
  const shares = sharePlaces(false);
  const places = localPlaces(cwd, { dist: publish.dist, out: publish.out, distShares: shares.distRoot, staging: resolve(cwd, process.env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private") });

  // The build must be the one the environment asks for, also when it was made earlier (--skip-build).
  const mismatch = checkBuildMatchesEnv({
    siteUrl,
    noindex,
    robots: await readIfExists(join(places.dist, "robots.txt")),
    indexHtml: (await readIfExists(join(places.dist, "index.html"))) ?? "",
  });
  if (mismatch.length > 0) {
    throw new Error(`dist/ does not match the settings of this deploy (rebuild with "pnpm run deploy" without --skip-build):\n  ${mismatch.join("\n  ")}`);
  }

  // The plan: what to delete NOW (privacy) and later, from the last recorded manifest.
  const index = await readIndex(publish);
  if (index === null) throw new Error('No index: run "pnpm pipeline" first (or deploy without --skip-build).');
  const tree = await currentTree(publish).catch(() => null);
  if (tree === null) throw new Error('No public build in dist/: run "pnpm build" first (or deploy without --skip-build).');
  if (!(await isDirectory(places.distFull))) throw new Error('No dist-full/: run "pnpm build:full" first (or deploy without --skip-build).');
  // Every published media file must be in the tree: a missing `.chronicle/media` would otherwise queue live files for removal.
  const gaps = missingPublicMedia(index.photos, new Set(Object.keys(tree.files)));
  if (gaps.length > 0) throw new Error(`${gaps.length} media file(s) of published photos are missing from ${places.media}: run "pnpm pipeline" (or deploy without --skip-build).`);
  const { manifest: previous, recorded } = await previousManifest(publish);
  const plan = planPublish(previous, tree, index);

  // Which shares are live, and that each has a build to upload.
  const now = new Date();
  const sharesFile = await readShares(shares.sharesFile);
  const live = sharesFile.shares.filter((share) => isActive(share, Math.floor(now.getTime() / 1000)));
  const missing = (await Promise.all(live.map(async (share) => ((await isDirectory(join(places.distShares, share.id, "site"))) ? null : share.id)))).filter((id) => id !== null);
  if (missing.length > 0) throw new Error(`${missing.length} live share(s) have no build in dist-shares/: run "pnpm build:shares" (or deploy without --skip-build).`);

  // A share build must come from the index that is about to be published (also with --skip-build): an older one
  // keeps removed or newly hidden photos in the share.
  const fingerprint = indexFingerprint((await readIfExists(join(publish.out, "index.json"))) ?? "");
  const stale = (await Promise.all(live.map(async (share) => staleShareBuild(await readIfExists(join(places.distShares, share.id, "media.json")), fingerprint)))).filter((reason) => reason !== null);
  if (stale.length > 0) throw new Error(`${stale.length} live share build(s) are not from the current index (${[...new Set(stale)].join("; ")}): run "pnpm build:shares" (or deploy without --skip-build).`);

  // The share builds are scanned like the public site (the shared item's own photos allowed) before they go up.
  const contentDir = process.env["CHRONICLE_CONTENT_DIR"]?.trim();
  const registry = contentDir ? await loadPeople(join(resolve(contentDir), "people.yaml")) : undefined;
  const needles = buildNeedles(index, registry?.entries.map((entry) => entry.name), publicAuthorAttributions);
  const shareIdsAll = sharesFile.shares.map((share) => share.id);
  const shareScan = await scanShareBuilds(index, needles, live, shares.distRoot, shareIdsAll);
  if (shareScan.leaks.length > 0) {
    const lines = shareScan.leaks.slice(0, 20).map((leak) => `  ${redactShareIds(describeLeak(leak, false), shareIdsAll)}`);
    throw new Error(`${shareScan.leaks.length} leak(s) in the share builds; nothing was uploaded (a stale or wrong build? "pnpm build:shares"; a dead share? "pnpm share revoke"):\n${lines.join("\n")}`);
  }

  const privateFiles: PrivateFile[] = [];
  for (const name of SECRET_FILES) {
    if ((await stat(join(places.staging, name)).catch(() => null))?.isFile()) privateFiles.push(name);
  }

  // Media that changed side, and private files that left `.chronicle/media-private/`.
  const privateNow = await currentPrivateMedia(publish);
  const privateBefore = await readPrivateRecord(publish);
  const changes = planMedia(new Set(Object.keys(previous.files)), new Set(Object.keys(tree.files)), privateBefore === null ? null : new Set(privateBefore), new Set(privateNow));

  // Superseded files wait seven days (public assets and private media alike); once past it they go, on every run.
  // A path that is in use again (or still local) never goes.
  const laterPath = join(publish.stateDir, "deploy-later.json");
  const laterText = await readIfExists(laterPath); // only a missing file is "nothing waiting"
  const queued = laterText === null ? emptyLater() : parseLater(laterText);
  // Every run re-checks the waiting public files against the current index: one whose record went private (or
  // was removed) since it was queued is a privacy deletion now, not in a week.
  const { now: reclassified, state: laterState } = reclassifyLater(queued, index, tree);
  const inUse = { ...tree, files: { ...tree.files, ...Object.fromEntries(privateNow.map((rel) => [`media-private/${rel}`, "1"])) } };
  const stateNow = mergeLater(laterState, [...plan.deleteLater, ...changes.privateLater], inUse, now);
  const deleteLater = args.keepLater ? [] : dueLater(stateNow, inUse, now);

  // Top-level folders the last deploy had and this build no longer has (an unlisted section, a story index ...).
  const distTop = await listDist(places.dist);
  const removedRoutes = [...new Set(Object.keys(previous.files).filter((path) => path.includes("/")).map((path) => path.split("/")[0] ?? ""))]
    .filter((name) => name !== "" && name !== "media" && name !== "_astro" && !distTop.dirs.includes(name))
    .sort();

  const steps = buildSteps({
    config,
    dist: distTop,
    media: await isDirectory(places.media),
    mediaPrivate: await isDirectory(places.mediaPrivate),
    shareIds: live.map((share) => share.id),
    privateFiles,
    deleteNow: [...plan.deleteNow, ...reclassified],
    deleteLater,
    moves: { toPrivate: changes.toPrivate, toPublic: changes.toPublic },
    removedRoutes,
  });
  const waiting = withoutPaths(stateNow, deleteLater);

  const shareIds = live.map((share) => share.id);
  const show = (text: string) => console.log(redact(text, { password, ...(args.verbose ? {} : { shareIds }) }));
  console.log(`\nplan: ${plan.upload.length} new or changed public file(s), ${live.length} live share(s), ${steps.length} steps`);
  console.log(`plan: moved ${changes.toPrivate.length + changes.toPublic.length} (${changes.toPrivate.length} to private, ${changes.toPublic.length} to public), deleted now ${plan.deleteNow.length + reclassified.length}, deleted later (past retention) ${deleteLater.length}${args.keepLater ? " (skipped: --keep-later)" : ""}, waiting ${Object.keys(waiting.entries).length}`);
  if (reclassified.length > 0) {
    console.log(`plan: ${reclassified.length} waiting public file(s) belong to records that are no longer public; they are deleted NOW (privacy deletions).`);
    console.log("deploy: PURGE THE CDN CACHE for these paths after the deploy (hPanel -> CDN -> purge), a cached copy outlives the deletion:");
    for (const path of reclassified) console.log(`  /${path}`);
  }
  if (!recorded) console.log("plan: no recorded manifest, so the remote is treated as unknown: nothing can be computed as a privacy deletion, and stale files in public media are never deleted. Pages and data are mirrored with deletion inside their own folders.");
  if (privateBefore === null) console.log("plan: no record of the private media yet: it is recorded by this deploy, and files that left it can be pruned from the next one on.");

  const failures = await runSteps({ steps, config, places, args, password, show, shareIds, offline, stateDir: publish.stateDir });
  if (failures > 0 || args.dryRun) {
    if (args.dryRun && failures === 0) console.log("\ndry run: nothing was changed, nothing was recorded.");
    return failures > 0 ? 1 : 0;
  }

  // Only after everything went through: remember this tree as the published one, and what now waits.
  await recordManifest(publish, tree);
  await mkdir(publish.stateDir, { recursive: true });
  const record: DeployRecord = { commit, deployedAt: now.toISOString() };
  await writeFile(join(publish.stateDir, "last-deploy.json"), `${JSON.stringify(record, null, 2)}\n`);
  await recordPrivate(publish, privateNow);
  await mkdir(publish.stateDir, { recursive: true });
  await writeFile(laterPath, `${JSON.stringify(waiting, null, 2)}\n`);
  console.log(`\ndeploy: done and recorded. ${Object.keys(waiting.entries).length} superseded file(s) wait on the server (removed after ${RETENTION_DAYS} days, by the next deploy that runs after that).`);
  if (args.check) {
    console.log("\n$ pnpm check:live");
    await runPnpm(["check:live"]).catch((error: unknown) => {
      throw new Error(`The deploy is done and recorded, but the live check failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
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
  /** Where a refused login is recorded (`auth-guard.ts`). */
  stateDir: string;
};

/** Describes the steps without a connection (the offline dry run). */
function describeSteps(steps: readonly Step[], args: DeployArgs, show: (text: string) => void): void {
  for (const [position, step] of steps.entries()) {
    console.log(`\n[${position + 1}/${steps.length}] ${step.title}`);
    const removals = step.ops.filter((op) => op.op === "rm" && !op.recursive);
    if (!args.verbose && removals.length > 1) show(`  would: remove ${removals.length} file(s)`);
    for (const op of step.ops) if (args.verbose || !removals.includes(op)) show(`  would: ${describeOp(op)}`);
  }
}

/**
 * Runs (or, on a dry run, describes) the steps in order, in ONE lftp session: one login, checked before the
 * first step and never retried. A tolerant step only warns; any other failed step stops the run (the step
 * number is printed). Returns the number of failures.
 */
async function runSteps({ steps, config, places, args, password, show, shareIds, offline, stateDir }: RunInput): Promise<number> {
  if (offline) {
    describeSteps(steps, args, show);
    return 0;
  }
  const mode = { dryRun: args.dryRun, verbose: args.verbose, parallel: config.parallel };
  const session = startLftp(config, password, config.parallel);
  try {
    const login = await session.login();
    if (!login.ok) {
      if (login.kind === "auth") {
        await mkdir(stateDir, { recursive: true });
        await writeFile(join(stateDir, AUTH_FAILURE_FILE), authFailureRecord(new Date()));
        console.error(authFailureMessage(config.user));
      } else {
        console.error("deploy: could not log in to the FTP host or reach its root folder (not a refused password). Nothing was uploaded and nothing was retried; check the network and the host, then run again.");
      }
      if (args.verbose || login.kind !== "auth") console.error(redact(login.output, { password }));
      return 1;
    }
    await rm(join(stateDir, AUTH_FAILURE_FILE), { force: true });
    console.log("deploy: logged in (one FTP session for the whole deploy).");
    return await runStepsInSession(session, { steps, config, places, args, password, show, shareIds, offline, stateDir }, mode);
  } finally {
    await session.close();
  }
}

async function runStepsInSession(session: LftpSession, { steps, config, places, args, password, show, shareIds }: RunInput, mode: { dryRun: boolean; verbose: boolean; parallel: number }): Promise<number> {
  const indented = (line: string) => show(`  ${line}`);
  for (const [position, step] of steps.entries()) {
    const label = `[${position + 1}/${steps.length}] ${step.title}`;
    let ops: Op[] = step.ops;

    if (ops.some((op) => op.op === "prune-shares")) {
      ops = [];
      for (const op of step.ops) {
        if (op.op !== "prune-shares") {
          ops.push(op);
          continue;
        }
        const listing = await session.run([`cls -1 "${config.privateDir}/shares"`]);
        // A folder that is not there yet is an empty list; anything else (the session ended, no network) is a failure.
        if (!listing.ok && (listing.exited || !/Access failed|No such file/.test(listing.output))) throw new Error(`Could not list the shares folder:\n${redact(listing.output, { password })}`);
        ops.push(...pruneShareOps(config, listing.ok ? parseListing(listing.output) : [], op.keep));
      }
      const problems = checkSteps([{ ...step, ops }], config);
      if (problems.length > 0) throw new Error(`Refusing to deploy, the share cleanup breaks its own rules:\n  ${problems.join("\n  ")}`);
    }

    console.log(`\n${label}`);
    // `--dry-run --connect`: lftp's own dry run for the mirrors (read-only); everything else is only described.
    const toRun = args.dryRun ? ops.filter((op) => op.op === "mirror") : ops;
    if (args.dryRun) for (const op of ops) if (op.op !== "mirror") show(`  would: ${describeOp(op)}`);
    if (toRun.length === 0) continue;
    if (args.verbose && !args.dryRun) for (const op of toRun) show(`  ${describeOp(op)}`);
    const result = await session.run(toRun.map((op) => renderOp(op, places, mode)), indented);
    // A step that may fail (chmod of a folder the gate has not made yet) only warns, as long as the session lives.
    if (!result.ok && step.tolerateFailure === true && !result.exited && !args.dryRun) {
      show(`  (step ${position + 1} may fail; skipped)`);
      continue;
    }
    if (!result.ok) {
      console.error(redact(`deploy: step ${position + 1} failed${result.exited ? " (lftp ended)" : ""}. Nothing was recorded; it is safe to run the deploy again.${args.verbose ? "" : " --verbose shows more."}`, { shareIds, password }));
      return 1;
    }
  }
  return 0;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error)));
  return 1;
});
