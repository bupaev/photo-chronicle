import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The environment of the end-to-end build and preview: output, dist and Astro cache folders of
 * their own, media linked into the dist, and the media base fixed (whatever `.env` says).
 */
export const E2E_ENV = {
  CHRONICLE_OUT_DIR: join(ROOT, ".chronicle-e2e"),
  CHRONICLE_DIST_DIR: join(ROOT, ".dist-e2e"),
  CHRONICLE_CACHE_DIR: join(ROOT, "node_modules", ".astro-e2e"),
  CHRONICLE_LINK_MEDIA: "1",
  PUBLIC_MEDIA_BASE: "/media",
} as const;
