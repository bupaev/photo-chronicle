import { defineConfig, devices } from "@playwright/test";
import { E2E_ENV } from "./e2e/env.ts";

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
    command: `node e2e/prepare.ts && pnpm exec astro preview --port ${PORT} --ignore-lock`,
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
      testIgnore: /\.mobile\.spec\.ts$/,
    },
    {
      // Touch, 375 px wide: the specs that are about the small screen.
      name: "mobile-chrome",
      use: { ...devices["Pixel 7"], viewport: { width: 375, height: 812 } },
      testMatch: /(\.mobile|layout|console)\.spec\.ts$/,
    },
  ],
});
