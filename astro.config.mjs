// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { chronicleAudience } from "./integrations/chronicle-audience.ts";
import { chronicleMedia } from "./integrations/chronicle-media.ts";

// The end-to-end tests build into a folder and a cache of their own (e2e/prepare.ts), so that the
// owner's dist/ and Astro cache stay untouched, and read their environment variables from a
// folder of their own instead of the repository's `.env` files.
const { CHRONICLE_DIST_DIR, CHRONICLE_CACHE_DIR, CHRONICLE_ENV_DIR } = process.env;

// The full build (`pnpm build:full`) and a share build (`pnpm share`) are served behind the login
// gate and have no sitemap: they are not for search engines.
const gated = ["full", "share"].includes(process.env.CHRONICLE_AUDIENCE?.trim().toLowerCase() ?? "");

export default defineConfig({
  output: "static",
  ...(CHRONICLE_DIST_DIR ? { outDir: CHRONICLE_DIST_DIR } : {}),
  ...(CHRONICLE_CACHE_DIR ? { cacheDir: CHRONICLE_CACHE_DIR } : {}),
  ...(CHRONICLE_ENV_DIR ? { vite: { envDir: CHRONICLE_ENV_DIR } } : {}),
  site: "https://photo.paulbu.com",
  // Only links marked `data-astro-prefetch` are prefetched (the previous and next photo).
  prefetch: { prefetchAll: false, defaultStrategy: "hover" },
  integrations: [
    chronicleAudience(),
    // The unlisted sections (`/u/<slug>/`) are reachable by their secret link only.
    ...(gated
      ? []
      : [sitemap({ filter: (page) => !new URL(page).pathname.startsWith("/u/") })]),
    chronicleMedia(),
  ],
});
