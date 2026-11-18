import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * What the login gate deploys outside the public site must never be committed: the full build
 * (private pages and data), the staging folder of the private server files, and the files in it
 * that hold secrets. Asked of git itself, so the rules in `.gitignore` are what is tested.
 */
const MUST_BE_IGNORED = [
  "dist-full/index.html",
  "dist-full/data/search.json",
  ".dist-e2e-full/index.html",
  ".chronicle-private/users.json",
  ".chronicle-private/config.php",
  ".chronicle-private/state/rl-ip-x.json",
  ".chronicle-private-dev/users.json",
  ".chronicle-private-dev/session-secret",
  ".chronicle-private/shares.json",
  ".chronicle-private-dev/shares.json",
  "dist-shares/x/site/index.html",
  "dist-shares/x/media.json",
  ".dist-e2e-shares/x/site/index.html",
  ".gate-dev/full/index.html",
  ".gate-dev/private/config.php",
];

describe("gitignore", () => {
  it("ignores the full build and the private staging folder", () => {
    for (const path of MUST_BE_IGNORED) {
      const result = spawnSync("git", ["check-ignore", "--quiet", "--", path], {
        cwd: import.meta.dirname,
      });
      expect(result.status, path).toBe(0);
    }
  });
});
