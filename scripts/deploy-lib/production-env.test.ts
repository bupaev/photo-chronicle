import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PRODUCTION_KEYS, requireProductionEnv } from "./production-env.ts";

const dirs: string[] = [];
function project(text: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "prod-env-"));
  dirs.push(dir);
  if (text !== null) writeFileSync(join(dir, ".env.production"), text);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("requireProductionEnv", () => {
  it("refuses a missing file, and one without the site URL", () => {
    expect(() => requireProductionEnv(project(null))).toThrow(".env.production is missing");
    expect(() => requireProductionEnv(project("CHRONICLE_FTP_HOST=h\n"))).toThrow("CHRONICLE_SITE_URL");
  });

  it("returns the keys of a good file", () => {
    expect(requireProductionEnv(project("CHRONICLE_SITE_URL=https://photos.example.com\nCHRONICLE_NOINDEX=1\n")).sort()).toEqual(["CHRONICLE_NOINDEX", "CHRONICLE_SITE_URL"]);
  });

  it("names every key of the live site, and none of the local ones", () => {
    expect(PRODUCTION_KEYS).toContain("CHRONICLE_SESSION_SECRET");
    expect(PRODUCTION_KEYS).toContain("CHRONICLE_FTP_HOST");
    for (const local of ["CHRONICLE_CONTENT_DIR", "CHRONICLE_OUT_DIR", "CHRONICLE_SECRET", "PUBLIC_MEDIA_BASE"]) expect(PRODUCTION_KEYS).not.toContain(local);
  });
});
