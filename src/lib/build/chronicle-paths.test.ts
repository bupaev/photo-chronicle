import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocalEnv } from "./chronicle-paths";

describe("loadLocalEnv", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("takes the local keys of .env, lets the process environment win, and never takes a key of the live site", () => {
    const dir = mkdtempSync(join(tmpdir(), "paths-"));
    writeFileSync(
      join(dir, ".env"),
      "CHRONICLE_OUT_DIR=out-from-file\nCHRONICLE_CONTENT_DIR=content-from-file\nCHRONICLE_SITE_URL=https://photos.example.com\nCHRONICLE_NOINDEX=1\nCHRONICLE_SESSION_SECRET=abc\nCHRONICLE_FTP_HOST=h\n",
    );
    for (const key of ["CHRONICLE_OUT_DIR", "CHRONICLE_SITE_URL", "CHRONICLE_NOINDEX", "CHRONICLE_SESSION_SECRET", "CHRONICLE_FTP_HOST"]) delete process.env[key];
    process.env["CHRONICLE_CONTENT_DIR"] = "from-shell";
    loadLocalEnv(dir);
    expect(process.env["CHRONICLE_OUT_DIR"]).toBe("out-from-file");
    expect(process.env["CHRONICLE_CONTENT_DIR"]).toBe("from-shell");
    for (const key of ["CHRONICLE_SITE_URL", "CHRONICLE_NOINDEX", "CHRONICLE_SESSION_SECRET", "CHRONICLE_FTP_HOST"]) expect(process.env[key]).toBeUndefined();
  });

  it("does nothing without a .env", () => {
    expect(() => loadLocalEnv(mkdtempSync(join(tmpdir(), "paths-")))).not.toThrow();
  });
});
