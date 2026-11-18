import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertFullBuildOutDir, fullAudienceHost, resolveAudience } from "./audience";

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

  it("allows the full audience in a build only into the configured full-build root", () => {
    expect(resolveAudience("full", false, "dist-full")).toBe("full");
    expect(resolveAudience("FULL", false, ".dist-e2e-full", { fullRoot: ".dist-e2e-full" })).toBe("full");
  });

  it("refuses a full build into the public folder, however it is written", () => {
    for (const outDir of ["dist", "dist/", "./dist", "dist/../dist", undefined, "", "  ", "public", "public/x"]) {
      expect(() => resolveAudience("full", false, outDir), String(outDir)).toThrow(/full/);
    }
  });

  it("refuses any folder that is not exactly the full-build root", () => {
    for (const outDir of ["build", ".dist-e2e", "public_html", "dist2", "dist-full/sub", "dist-full2", "other-full", ".."]) {
      expect(() => resolveAudience("full", false, outDir), outDir).toThrow(/not the configured full-build root|published/);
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
  function project(): string {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "chronicle-audience-")));
    mkdirSync(join(cwd, "dist"));
    mkdirSync(join(cwd, "public"));
    mkdirSync(join(cwd, ".chronicle", "media"), { recursive: true });
    return cwd;
  }
  const options = (cwd: string, extra: object = {}) => ({ cwd, publicMediaDir: join(cwd, ".chronicle", "media"), ...extra });

  it("follows a symlink that leads to the public folder, and refuses a link in the path at all", () => {
    const cwd = project();
    symlinkSync(join(cwd, "dist"), join(cwd, "dist-full"), "dir");
    expect(() => assertFullBuildOutDir("dist-full", options(cwd))).toThrow(/published|symbolic/);
    // A link elsewhere in the path, to a harmless folder, is refused too.
    const cwd2 = project();
    mkdirSync(join(cwd2, "real"));
    symlinkSync(join(cwd2, "real"), join(cwd2, "linked"), "dir");
    expect(() => assertFullBuildOutDir("linked/dist-full", options(cwd2, { fullRoot: "linked/dist-full" }))).toThrow(/symbolic/);
  });

  it("uses the nearest existing ancestor, so a root under a link to dist is caught before it exists", () => {
    const cwd = project();
    symlinkSync(join(cwd, "dist"), join(cwd, "out"), "dir");
    expect(() => assertFullBuildOutDir("out/full", options(cwd, { fullRoot: "out/full" }))).toThrow(/published/);
  });

  it("refuses a root inside the public folder, public/ or the public media folder", () => {
    const cwd = project();
    for (const root of ["dist/full", "public/full", ".chronicle/media/full", ".chronicle/media"]) {
      expect(() => assertFullBuildOutDir(root, options(cwd, { fullRoot: root })), root).toThrow(/published/);
    }
  });

  it("accepts the default root of a clean project, existing or not", () => {
    const cwd = project();
    expect(() => assertFullBuildOutDir("dist-full", options(cwd))).not.toThrow();
    mkdirSync(join(cwd, "dist-full"));
    expect(() => assertFullBuildOutDir(join(cwd, "dist-full"), options(cwd))).not.toThrow();
  });
});

describe("fullAudienceHost", () => {
  it("keeps the full audience on this machine and refuses anything wider", () => {
    for (const host of [undefined, false, "127.0.0.1", "localhost", "::1"]) expect(fullAudienceHost(host)).toBe("127.0.0.1");
    for (const host of [true, "0.0.0.0", "192.168.1.5", "", "::"]) expect(() => fullAudienceHost(host), String(host)).toThrow(/127\.0\.0\.1/);
  });
});
