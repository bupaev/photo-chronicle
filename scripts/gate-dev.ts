/**
 * `pnpm gate:dev`: the whole site with its login gate on this machine, the way the live host runs
 * it: the public build, the full build, and `php -S` with `gate/dev-router.php` in front of them
 * (docs/development.md). The users are the ones of `pnpm users` (`.chronicle-private/users.json`);
 * the session secret is the one in `.env` or, without one, a random secret for this run only
 * (sessions then end when the server stops).
 *
 * Everything it makes is in `.gate-dev/` (public build, full build, config, rate-limit state): the
 * owner's `dist/`, `dist-full/` and `.chronicle-private/` are read, never written. The server
 * listens on 127.0.0.1:4403 (`CHRONICLE_GATE_DEV_PORT`), which is not the dev server's port.
 * PHP needs to be installed; Chromium and Firefox accept the Secure cookie on 127.0.0.1, Safari does not.
 */
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { chroniclePrivateMediaDir } from "../src/lib/build/chronicle-paths.ts";
import { renderConfig } from "./gate-lib/gate-config.ts";
import { writePrivateFile } from "./gate-lib/users-store.ts";

const root = resolve(import.meta.dirname, "..");
const work = join(root, ".gate-dev");
const staging = resolve(process.env["CHRONICLE_STAGING_DIR"]?.trim() || join(root, ".chronicle-private"));
const port = Number(process.env["CHRONICLE_GATE_DEV_PORT"] ?? 4403);

if (!Number.isInteger(port) || port < 1024 || port > 65535 || [4321, 4322, 4400, 4401].includes(port)) {
  throw new Error("CHRONICLE_GATE_DEV_PORT must be a free port from 1024 up, not one of the dev, preview or test servers' (4321, 4322, 4400, 4401).");
}
const usersFile = join(staging, "users.json");
if (!existsSync(usersFile)) {
  throw new Error(`No users yet: run "pnpm users add <login>" first (it writes ${usersFile}).`);
}

const publicDir = join(work, "public");
const fullDir = join(work, "full");
const base = { ...process.env };
// Two builds: the public site, with its media folder linked in, and the full one. Different
// folders and Astro caches, so the owner's `dist/` and `dist-full/` stay as they are.
for (const [label, env] of [
  ["public build", { ...base, CHRONICLE_DIST_DIR: publicDir, CHRONICLE_CACHE_DIR: join(work, "cache-public"), CHRONICLE_LINK_MEDIA: "1" }],
  ["full build", { ...base, CHRONICLE_DIST_DIR: fullDir, CHRONICLE_CACHE_DIR: join(work, "cache-full"), CHRONICLE_AUDIENCE: "full", CHRONICLE_LINK_MEDIA: "0" }],
] as const) {
  console.log(`[gate:dev] ${label} into ${env.CHRONICLE_DIST_DIR}`);
  execFileSync("pnpm", ["exec", "astro", "build"], { cwd: root, env, stdio: "inherit" });
}

const secret = process.env["CHRONICLE_SESSION_SECRET"]?.trim() || randomBytes(32).toString("hex");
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
