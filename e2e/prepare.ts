/**
 * Prepares everything the end-to-end tests run against, and nothing of the owner's:
 *
 *   1. the synthetic content root (`e2e/.content`, rebuilt only when its generator changed),
 *   2. the pipeline over it into `.chronicle-e2e/` (incremental, so re-runs take a moment),
 *   3. a static build against that output into `.dist-e2e/`, with its media folder linked in,
 *   4. the full build (private and unlisted photos, for the login gate) into `.dist-e2e-full/`,
 *   5. the share builds (`pnpm share`'s code) of a fictitious private album, photo and public
 *      story with a private photo, and of one share that is expired, into `.dist-e2e-shares/`.
 *
 * `playwright.config.ts` runs this before it starts `astro preview`; it is also fine to run by
 * hand (`node e2e/prepare.ts`). The owner's `.env`, `.chronicle/` and `dist/` are never read or
 * written: every path comes from the environment set here, and Astro is pointed at an empty folder
 * for its own `.env*` lookup (`CHRONICLE_ENV_DIR`, `astro.config.mjs`). Not isolated: variables
 * already present in the shell that runs the tests are inherited, as for any process.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { EMPTY_SHARES } from "../src/lib/shares.ts";
import { buildShare } from "../scripts/gate-lib/share-build.ts";
import { addShare, writeShares } from "../scripts/gate-lib/shares-store.ts";
import { E2E_ENV, E2E_FULL_ENV, E2E_SHARES_ENV, ROOT } from "./env.ts";
import { GATE_SHARE_DAYS, GATE_SHARES } from "./gate-env.ts";
import { CONTENT_DIR, ensureContent } from "./fixtures/build-content.ts";

async function step<T>(label: string, work: () => T | Promise<T>): Promise<T> {
  const started = Date.now();
  const result = await work();
  console.log(`[e2e] ${label}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return result;
}

const env = { ...process.env, ...E2E_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR };
mkdirSync(E2E_ENV.CHRONICLE_ENV_DIR, { recursive: true });

const started = Date.now();
const rebuilt = await ensureContent();
console.log(`[e2e] content: ${rebuilt ? "generated" : "up to date"} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
await step("pipeline", () =>
  execFileSync(process.execPath, ["pipeline/cli.ts"], { cwd: ROOT, env, stdio: "inherit" }),
);
await step("build", () =>
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: ROOT, env, stdio: "inherit" }),
);
// The full build is scanned by nobody: it is private by design and served only behind the gate.
const fullEnv = { ...process.env, ...E2E_FULL_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR };
await step("build (full)", () =>
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: ROOT, env: fullEnv, stdio: "inherit" }),
);

// The share links of the gate tests, made the way `pnpm share add` makes them: a record in the
// store, then the build. Fixed fictitious ids, so the specs can name them.
const sharesFile = E2E_SHARES_ENV.CHRONICLE_SHARES_FILE;
const places = { sharesFile, distRoot: E2E_SHARES_ENV.CHRONICLE_SHARES_DIST_DIR };
rmSync(places.distRoot, { recursive: true, force: true });
rmSync(dirname(sharesFile), { recursive: true, force: true });
const now = Math.floor(Date.now() / 1000);
let shares = EMPTY_SHARES;
for (const { id, kind, target } of GATE_SHARES) {
  shares = addShare(shares, { id, kind, target, days: GATE_SHARE_DAYS, now, note: "e2e" }).file;
}
await writeShares(sharesFile, shares);
await step("shares", async () => {
  for (const record of shares.shares) {
    // The index of the run (`CHRONICLE_OUT_DIR`) is read from the environment of the build.
    await buildShare(record, places, { ...E2E_SHARES_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR }, ROOT);
  }
});
// Now one of them ends: its expiry is moved into the past (a build of an expired share is refused).
await writeShares(sharesFile, {
  version: 1,
  shares: shares.shares.map((record) =>
    record.id === GATE_SHARES[3].id ? { ...record, created: now - 20 * 86_400, expires: now - 3_600 } : record,
  ),
});

// The main safeguard of access control: nothing private may be in what was just built. It runs last, with
// the shares in place, so that it also proves a share's id and pages are not in the public build.
await step("check:leaks", () =>
  execFileSync(process.execPath, ["scripts/check-leaks.ts"], {
    cwd: ROOT,
    env: { ...env, CHRONICLE_SHARES_FILE: sharesFile, CHRONICLE_SHARES_DIST_DIR: places.distRoot },
    stdio: "inherit",
  }),
);
