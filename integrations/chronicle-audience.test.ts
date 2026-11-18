import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serializeShares, sharePath } from "../src/lib/shares.ts";
import { chronicleAudience } from "./chronicle-audience.ts";

const ID = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";

function shareEnv(): void {
  const dir = mkdtempSync(join(tmpdir(), "chronicle-audience-hook-"));
  const file = join(dir, "shares.json");
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(file, serializeShares({ version: 1, shares: [{ id: ID, kind: "album", target: "a", path: sharePath("album", "a"), created: now - 10, expires: now + 1000 }] }));
  vi.stubEnv("CHRONICLE_AUDIENCE", "share");
  vi.stubEnv("CHRONICLE_SHARE_ID", ID);
  vi.stubEnv("CHRONICLE_SHARES_FILE", file);
  vi.stubEnv("CHRONICLE_DIST_DIR", `dist-shares/${ID}/site`);
}

function setup(command: string): void {
  const hook = chronicleAudience().hooks["astro:config:setup"] as unknown as (options: unknown) => void;
  hook({
    command,
    config: { outDir: pathToFileURL(join(process.cwd(), "dist-shares", ID, "site") + "/"), server: {} },
    logger: { warn: () => undefined },
    updateConfig: () => undefined,
  });
}

describe("the audience integration", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets a share be built, and refuses to serve one with astro preview, dev or sync", () => {
    shareEnv();
    expect(() => setup("build")).not.toThrow();
    for (const command of ["preview", "dev", "sync"]) {
      expect(() => setup(command), command).toThrow(/share/);
    }
  });
});
