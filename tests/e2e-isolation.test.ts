import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { E2E_ENV, E2E_FULL_ENV, E2E_SHARES_ENV, ROOT } from "../e2e/env";

/**
 * The end-to-end run must not read or write the owner's `.env`, `.chronicle/` or `dist/`. These
 * checks cover the configuration; the reads themselves were observed with a tracing preload when
 * this was set up (see docs/development.md).
 */

describe("e2e isolation", () => {
  it("keeps every folder of the run away from the owner's", () => {
    for (const [name, value] of [...Object.entries(E2E_ENV), ...Object.entries(E2E_FULL_ENV), ...Object.entries(E2E_SHARES_ENV)]) {
      if (!name.endsWith("_DIR") && name !== "CHRONICLE_SHARES_FILE") continue;
      const path = relative(ROOT, value);
      expect(path.startsWith(".."), name).toBe(false);
      expect([".chronicle", "dist", ""].includes(path), name).toBe(false);
    }
    // No `.env` file can be found next to the repository's own.
    expect(dirname(join(E2E_ENV.CHRONICLE_ENV_DIR, ".env"))).not.toBe(ROOT);
  });

  it("makes Astro look for `.env*` files in that folder", () => {
    const config = readFileSync(join(ROOT, "astro.config.mjs"), "utf8");
    expect(config).toContain("CHRONICLE_ENV_DIR");
    expect(config).toMatch(/envDir:\s*CHRONICLE_ENV_DIR/);
  });
});
