/**
 * `pnpm gate:dev`: the whole site with its login gate on this machine, the way the live host runs
 * it: the public build, the full build, and `php -S` with `gate/dev-router.php` in front of them
 * (docs/development.md). Its users are the dev users of `pnpm users --dev`
 * (`.chronicle-private-dev/users.json`), its session secret is its own (`.chronicle-private-dev/
 * session-secret`, made on first run); it refuses the production secret of `.env`.
 *
 * Everything it makes is in `.gate-dev/` (public build, full build, config, rate-limit state): the
 * owner's `dist/`, `dist-full/` and `.chronicle-private/` are read, never written. The server
 * listens on 127.0.0.1:4403 (`CHRONICLE_GATE_DEV_PORT`), which is not the dev server's port.
 * PHP needs to be installed; Chromium and Firefox accept the Secure cookie on 127.0.0.1, Safari does not.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chroniclePrivateMediaDir } from "../src/lib/build/chronicle-paths.ts";
import { renderConfig } from "./gate-lib/gate-config.ts";
import { resolveDevSecret } from "./gate-lib/dev-secret.ts";
import { sharePlaces } from "./gate-lib/share-build.ts";
import { writePrivateFile } from "./gate-lib/users-store.ts";

const root = resolve(import.meta.dirname, "..");
const work = join(root, ".gate-dev");
// Its own users and its own secret: the live gate's (.chronicle-private/) are never read here.
const staging = join(root, ".chronicle-private-dev");
const port = Number(process.env["CHRONICLE_GATE_DEV_PORT"] ?? 4403);

if (!Number.isInteger(port) || port < 1024 || port > 65535 || [4321, 4322, 4400, 4401].includes(port)) {
  throw new Error("CHRONICLE_GATE_DEV_PORT must be a free port from 1024 up, not one of the dev, preview or test servers' (4321, 4322, 4400, 4401).");
}
const usersFile = join(staging, "users.json");
if (!existsSync(usersFile)) {
  throw new Error(`No dev users yet: run "pnpm users --dev add <login>" first (it writes ${usersFile}).`);
}

const publicDir = join(work, "public");
const fullDir = join(work, "full");
const base = { ...process.env };
// Two builds: the public site, with its media folder linked in, and the full one. Different
// folders and Astro caches, so the owner's `dist/` and `dist-full/` stay as they are.
for (const [label, env] of [
  ["public build", { ...base, CHRONICLE_DIST_DIR: publicDir, CHRONICLE_CACHE_DIR: join(work, "cache-public"), CHRONICLE_LINK_MEDIA: "1" }],
  ["full build", { ...base, CHRONICLE_DIST_DIR: fullDir, CHRONICLE_FULL_DIST_DIR: fullDir, CHRONICLE_CACHE_DIR: join(work, "cache-full"), CHRONICLE_AUDIENCE: "full", CHRONICLE_LINK_MEDIA: "0" }],
] as const) {
  console.log(`[gate:dev] ${label} into ${env.CHRONICLE_DIST_DIR}`);
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: root, env, stdio: "inherit" });
}

// The share links of the dev store (`pnpm share --dev`), built again so that they match the index of
// this run; the gate serves them from the dev store and its builds (dist-shares/), never the live ones.
const shares = sharePlaces(true);
if (existsSync(shares.sharesFile)) {
  console.log("[gate:dev] shares (dev store)");
  execFileSync(process.execPath, ["scripts/build-shares.ts", "--dev"], { cwd: root, env: base, stdio: "inherit" });
}

const secretFile = join(staging, "session-secret");
const { secret, fresh } = resolveDevSecret(
  process.env["CHRONICLE_DEV_SESSION_SECRET"],
  existsSync(secretFile) ? readFileSync(secretFile, "utf8") : undefined,
  [process.env["CHRONICLE_SESSION_SECRET"], process.env["CHRONICLE_SECRET"]],
);
if (fresh) await writePrivateFile(secretFile, `${secret}\n`);
const origin = `http://127.0.0.1:${port}`;
await writePrivateFile(
  join(work, "private", "config.php"),
  renderConfig({
    sessionSecret: secret,
    siteOrigin: origin,
    paths: {
      site_dir: fullDir,
      private_media_dir: chroniclePrivateMediaDir(),
      users_file: usersFile,
      state_dir: join(work, "private", "state"),
      shares_file: shares.sharesFile,
      shares_dir: shares.distRoot,
    },
  }),
);

console.log(`[gate:dev] ${origin}  (Ctrl-C stops it)`);
const server = spawn("php", ["-S", `127.0.0.1:${port}`, "-t", publicDir, "gate/dev-router.php"], {
  cwd: root,
  env: { ...process.env, CHRONICLE_GATE_DEV_PRIVATE_DIR: join(work, "private") },
  stdio: "inherit",
});
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill(signal));
