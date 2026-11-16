import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the production build served by `pnpm preview:local` (the media
 * folder symlinked into `dist/`), on a port of their own so a running `pnpm dev` is left alone.
 * `--ignore-lock` keeps astro preview in the foreground, which Playwright needs, even when it
 * is started from an AI agent's shell (astro would otherwise detach it).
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
    command: `pnpm preview:local --port ${PORT} --ignore-lock`,
    url: BASE_URL,
    timeout: 180_000,
    reuseExistingServer: !process.env["CI"],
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
