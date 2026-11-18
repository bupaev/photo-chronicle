/**
 * Prepares everything the end-to-end tests run against, and nothing of the owner's:
 *
 *   1. the synthetic content root (`e2e/.content`, rebuilt only when its generator changed),
 *   2. the pipeline over it into `.chronicle-e2e/` (incremental, so re-runs take a moment),
 *   3. a static build against that output into `.dist-e2e/`, with its media folder linked in,
 *   4. the full build (private and unlisted photos, for the login gate) into `.dist-e2e-full/`.
 *
 * `playwright.config.ts` runs this before it starts `astro preview`; it is also fine to run by
 * hand (`node e2e/prepare.ts`). The owner's `.env`, `.chronicle/` and `dist/` are never read or
 * written: every path comes from the environment set here, and Astro is pointed at an empty folder
 * for its own `.env*` lookup (`CHRONICLE_ENV_DIR`, `astro.config.mjs`). Not isolated: variables
 * already present in the shell that runs the tests are inherited, as for any process.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { E2E_ENV, E2E_FULL_ENV, ROOT } from "./env.ts";
import { CONTENT_DIR, ensureContent } from "./fixtures/build-content.ts";

function step<T>(label: string, work: () => T): T {
  const started = Date.now();
  const result = work();
  console.log(`[e2e] ${label}: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return result;
}

const env = { ...process.env, ...E2E_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR };
mkdirSync(E2E_ENV.CHRONICLE_ENV_DIR, { recursive: true });

const started = Date.now();
const rebuilt = await ensureContent();
console.log(`[e2e] content: ${rebuilt ? "generated" : "up to date"} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
step("pipeline", () =>
  execFileSync(process.execPath, ["pipeline/cli.ts"], { cwd: ROOT, env, stdio: "inherit" }),
);
step("build", () =>
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: ROOT, env, stdio: "inherit" }),
);
// The main safeguard of access control: nothing private may be in what was just built.
step("check:leaks", () =>
  execFileSync(process.execPath, ["scripts/check-leaks.ts"], { cwd: ROOT, env, stdio: "inherit" }),
);
// The full build is scanned by nobody: it is private by design and served only behind the gate.
const fullEnv = { ...process.env, ...E2E_FULL_ENV, CHRONICLE_CONTENT_DIR: CONTENT_DIR };
step("build (full)", () =>
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: ROOT, env: fullEnv, stdio: "inherit" }),
);
