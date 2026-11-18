import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertFullBuildOutDir, resolveAudience } from "./audience";

describe("resolveAudience", () => {
  it("is public unless told otherwise", () => {
    for (const dev of [true, false]) {
      expect(resolveAudience(undefined, dev)).toBe("public");
      expect(resolveAudience("", dev)).toBe("public");
      expect(resolveAudience(" Public ", dev)).toBe("public");
    }
  });

  it("allows the full audience in the dev server", () => {
    expect(resolveAudience("full", true)).toBe("full");
    expect(resolveAudience("FULL", true)).toBe("full");
  });

  it("allows the full audience in a build only into a folder of its own", () => {
    expect(resolveAudience("full", false, "dist-full")).toBe("full");
    expect(resolveAudience("FULL", false, ".dist-e2e-full")).toBe("full");
  });

  it("refuses a full build into the public folder, however it is written", () => {
    for (const outDir of ["dist", "dist/", "./dist", "dist/../dist", undefined, "", "  "]) {
      expect(() => resolveAudience("full", false, outDir), String(outDir)).toThrow(/full/);
    }
  });

  it("refuses a full build into a folder that does not say it is full", () => {
    for (const outDir of ["build", ".dist-e2e", "public_html", "dist2"]) {
      expect(() => resolveAudience("full", false, outDir), outDir).toThrow(/"full" in its name/);
    }
  });

  it("refuses every other value, in dev and in a build", () => {
    for (const dev of [true, false]) {
      expect(() => resolveAudience("private", dev)).toThrow(/must be/);
      expect(() => resolveAudience("1", dev)).toThrow(/must be/);
    }
  });
});

describe("assertFullBuildOutDir", () => {
  it("follows a symlink that leads to the public folder", () => {
    const cwd = mkdtempSync(join(tmpdir(), "chronicle-audience-"));
    mkdirSync(join(cwd, "dist"));
    symlinkSync(join(cwd, "dist"), join(cwd, "dist-full"), "dir");
    expect(() => assertFullBuildOutDir("dist-full", cwd)).toThrow(/public one/);
    expect(() => assertFullBuildOutDir("elsewhere-full", cwd)).not.toThrow();
  });
});
