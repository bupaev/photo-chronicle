import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The environment of the end-to-end build and preview: output, dist and Astro cache folders of
 * their own, an empty folder where Astro looks for `.env*` files (the repository's `.env` is not
 * read at all), media linked into the dist, and the media base fixed.
 */
export const E2E_ENV = {
  CHRONICLE_OUT_DIR: join(ROOT, ".chronicle-e2e"),
  CHRONICLE_DIST_DIR: join(ROOT, ".dist-e2e"),
  CHRONICLE_CACHE_DIR: join(ROOT, "node_modules", ".astro-e2e"),
  /** An empty folder: Vite/Astro read their `.env*` files from here, not from the repository. */
  CHRONICLE_ENV_DIR: join(ROOT, ".chronicle-e2e", "env"),
  /** A fixed test key for the unlisted slugs; not a real secret. */
  CHRONICLE_SECRET: "e2E-vK3nQ8dLw2YtRz7MbXc4JpHs9UaFg6Te1Aq",
  CHRONICLE_LINK_MEDIA: "1",
  PUBLIC_MEDIA_BASE: "/media",
  /** The synthetic Lightroom catalogue of the clips (`e2e/fixtures/build-content.ts`): a video is private without one. */
  CHRONICLE_LIGHTROOM_CATALOGS: join(ROOT, "e2e", ".catalogs"),
} as const;

/**
 * The environment of the full build (`pnpm build:full` in miniature): the same content and
 * folders as `E2E_ENV`, the full audience, and an output folder and cache of their own. It is the
 * site the login gate serves to a signed-in visitor. Nothing is linked into it.
 */
export const E2E_FULL_ENV = {
  ...E2E_ENV,
  CHRONICLE_AUDIENCE: "full",
  CHRONICLE_DIST_DIR: join(ROOT, ".dist-e2e-full"),
  /** The configured full-build root: the full build must write exactly here (`assertFullBuildOutDir`). */
  CHRONICLE_FULL_DIST_DIR: join(ROOT, ".dist-e2e-full"),
  CHRONICLE_CACHE_DIR: join(ROOT, "node_modules", ".astro-e2e-full"),
  CHRONICLE_LINK_MEDIA: "0",
} as const;

/**
 * The share builds of the gate tests: the store and the builds in folders of their own, and an Astro
 * cache of their own. `e2e/prepare.ts` makes them with the code `pnpm share` uses.
 */
export const E2E_SHARES_ENV = {
  ...E2E_ENV,
  CHRONICLE_SHARES_FILE: join(ROOT, ".chronicle-e2e", "shares", "shares.json"),
  CHRONICLE_SHARES_DIST_DIR: join(ROOT, ".dist-e2e-shares"),
  CHRONICLE_CACHE_DIR: join(ROOT, "node_modules", ".astro-e2e-shares"),
} as const;
