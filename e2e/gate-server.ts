/**
 * The web server of the gate tests (`playwright.config.ts` runs it as its web server):
 *
 *   1. prepares everything the other specs use too (`e2e/prepare.ts`: content, pipeline, the public
 *      build in `.dist-e2e/`, the full build in `.dist-e2e-full/`),
 *   2. writes a private folder for the gate in `.chronicle-e2e/gate/` (config, the test users, an empty
 *      rate-limit state), with the code that `pnpm gate:config` and `pnpm users` use,
 *   3. starts `php -S` with `gate/dev-router.php` on port 4401 over the public build, and
 *   4. starts `astro preview` on port 4400 for the specs that need no gate. Playwright waits for
 *      that one, so it is started last, after PHP accepts connections.
 *
 * It owns both children: they stop when it does.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import {
  addUser,
  EMPTY_USERS,
  writePrivateFile,
  writeUsers,
} from "../scripts/gate-lib/users-store.ts";
import { renderConfig } from "../scripts/gate-lib/gate-config.ts";
import { E2E_ENV, E2E_FULL_ENV, E2E_SHARES_ENV, ROOT } from "./env.ts";
import {
  GATE_COOKIE_SECURE,
  GATE_DIR,
  GATE_ORIGIN,
  GATE_PORT,
  GATE_PRIVATE_MEDIA,
  GATE_SESSION_SECRET,
  GATE_USERS,
} from "./gate-env.ts";

const PREVIEW_PORT = 4400;

execFileSync(process.execPath, ["e2e/prepare.ts"], { cwd: ROOT, stdio: "inherit" });

// A fresh private folder every run: no rate-limit state or sessions survive from the last one.
rmSync(GATE_DIR, { recursive: true, force: true });
mkdirSync(join(GATE_DIR, "state"), { recursive: true, mode: 0o700 });
await writePrivateFile(
  join(GATE_DIR, "config.php"),
  renderConfig({
    sessionSecret: GATE_SESSION_SECRET,
    siteOrigin: GATE_ORIGIN,
    cookieSecure: GATE_COOKIE_SECURE,
    clientIpHeader: "HTTP_X_E2E_CLIENT_IP",
    // php -S sees the test client as the local machine: it is the "proxy" that may name the client.
    trustedProxies: ["127.0.0.1", "::1"],
    paths: {
      site_dir: E2E_FULL_ENV.CHRONICLE_DIST_DIR,
      private_media_dir: GATE_PRIVATE_MEDIA,
      users_file: join(GATE_DIR, "users.json"),
      state_dir: join(GATE_DIR, "state"),
      // The share links and their builds, made by e2e/prepare.ts.
      shares_file: E2E_SHARES_ENV.CHRONICLE_SHARES_FILE,
      shares_dir: E2E_SHARES_ENV.CHRONICLE_SHARES_DIST_DIR,
    },
  }),
);
let users = EMPTY_USERS;
for (const [login, password] of Object.entries(GATE_USERS))
  users = addUser(users, login, password);
await writeUsers(join(GATE_DIR, "users.json"), users);

const children: ChildProcess[] = [];
function stopAll(): void {
  for (const child of children) child.kill("SIGTERM");
}
process.on("SIGTERM", () => {
  stopAll();
  process.exit(0);
});
process.on("SIGINT", () => {
  stopAll();
  process.exit(0);
});
process.on("exit", stopAll);

function start(command: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(command, args, { cwd: ROOT, env, stdio: "inherit" });
  children.push(child);
  // If either server dies, the run is over: say so instead of leaving tests to time out.
  child.on("exit", (code) => {
    console.error(`[e2e] ${command} ${args[0] ?? ""} exited with ${code}`);
    stopAll();
    process.exit(1);
  });
  return child;
}

function waitForPort(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 30_000;
    const attempt = (): void => {
      const socket = connect(port, "127.0.0.1");
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() > deadline) reject(new Error(`port ${port} did not open`));
        else setTimeout(attempt, 100);
      });
    };
    attempt();
  });
}

start(
  "php",
  [
    "-S",
    `127.0.0.1:${GATE_PORT}`,
    "-t",
    E2E_ENV.CHRONICLE_DIST_DIR,
    "gate/dev-router.php",
  ],
  {
    ...process.env,
    CHRONICLE_GATE_DEV_PRIVATE_DIR: GATE_DIR,
  },
);
await waitForPort(GATE_PORT);
start(
  "pnpm",
  ["exec", "astro", "preview", "--port", String(PREVIEW_PORT), "--ignore-lock"],
  {
    ...process.env,
    ...E2E_ENV,
  },
);
