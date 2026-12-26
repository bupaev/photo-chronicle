import { defineConfig, devices } from "@playwright/test";
import { E2E_ENV } from "./e2e/env.ts";
import { GATE_ORIGIN } from "./e2e/gate-env.ts";
import { chromeInstalled } from "./e2e/video-player-env.ts";

/**
 * End-to-end tests run against a production build of the synthetic content set
 * (`e2e/prepare.ts` generates it, runs the pipeline and builds into `.dist-e2e/`), served by
 * `astro preview` on a port of their own so a running `pnpm dev` is left alone. The owner's
 * content, `.chronicle/` and `dist/` are not involved. `--ignore-lock` keeps astro preview in
 * the foreground, which Playwright needs, even when it is started from an AI agent's shell.
 */
const PORT = 4400;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  retries: process.env["CI"] ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  webServer: {
    // Prepares the builds, then starts `astro preview` (the plain static site, this URL) and the
    // PHP test server of the login gate (GATE_ORIGIN) next to it: e2e/gate-server.ts.
    command: "node e2e/gate-server.ts",
    env: { ...E2E_ENV },
    url: BASE_URL,
    timeout: 300_000,
    // Never reuse a server: it could still be serving other content.
    reuseExistingServer: false,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      testIgnore: [/\.mobile\.spec\.ts$/, /[\\/]gate[\\/]/],
    },
    // Branded Chrome plays H.264 (the bundled Chromium cannot): the real-decode smoke test of the
    // video player and the player's specs. Only where Chrome is installed; `pnpm test:e2e:decode`.
    ...(chromeInstalled()
      ? [
          {
            name: "chrome",
            use: {
              ...devices["Desktop Chrome"],
              channel: "chrome",
              viewport: { width: 1440, height: 900 },
            },
            testMatch: /video-(player|decode)\.spec\.ts$/,
          },
        ]
      : []),
    {
      // The login gate: the same site behind `php -S` with gate/dev-router.php (e2e/gate-server.ts).
      name: "gate",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: GATE_ORIGIN },
      testMatch: /[\\/]gate[\\/].*\.spec\.ts$/,
    },
    {
      // Touch, 375 px wide: the specs that are about the small screen.
      name: "mobile-chrome",
      use: { ...devices["Pixel 7"], viewport: { width: 375, height: 812 } },
      testMatch: /(\.mobile|layout|console)\.spec\.ts$/,
    },
    {
      // A smoke run in WebKit (Safari's engine) of the specs about dialogs, focus, preferences,
      // the back/forward cache, zoom and downloads (WebKit has no file picker: the archive is
      // collected and saved at the end): the places where the engines differ most. Not the whole
      // suite. Install once with `pnpm exec playwright install webkit`.
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } },
      testMatch: /(settings|shortcuts|rail|search|tags|palette|preferences|bfcache|zoom|video-player|video-decode|download)\.spec\.ts$/,
      // The gate's specs have their own WebKit project below.
      testIgnore: /[\\/]gate[\\/]/,
    },
    {
      // The login gate's specs in WebKit (login, sign out, the cookie, private media): best effort.
      // The session cookie is Secure with the `__Host-` prefix, and WebKit does not treat
      // http://127.0.0.1 as a secure context the way Chromium does, so it may refuse to store it
      // here. Measured (2026-11-18): the raw-HTTP specs pass (15), the 8 that drive the signed-in browser fail
      // for that reason; no HTTPS proxy was set up. Run with `pnpm test:e2e:webkit-gate`; not part of `pnpm test:e2e`.
      name: "webkit-gate",
      use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 }, baseURL: GATE_ORIGIN },
      testMatch: /[\\/]gate[\\/](login|session)\.spec\.ts$/,
    },
    {
      // The phone settings sheet and the layout checks at 375 px in WebKit. The swipe and the
      // bfcache touch specs drive Chromium's input protocol and are not part of this project.
      name: "webkit-mobile",
      use: { ...devices["iPhone 14"], viewport: { width: 375, height: 812 } },
      testMatch: /(settings\.mobile|layout)\.spec\.ts$/,
    },
  ],
});
