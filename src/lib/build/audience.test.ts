import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertFullBuildOutDir, assertShareBuildOutDir, currentAudience, DEV_SIGNED_IN, fullAudienceHost, resolveAudience } from "./audience";

describe("the dev sign-in", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("opens the full audience in the dev server and never in a build", () => {
    vi.stubEnv("CHRONICLE_AUDIENCE", "public");
    expect(currentAudience(true)).toBe("public");
    vi.stubEnv(DEV_SIGNED_IN, "1");
    expect(currentAudience(true)).toBe("full");
    expect(currentAudience(false)).toBe("public");
  });
});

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

describe("share builds", () => {
  const ID = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";
  const OTHER = "Zm9vYmFyYmF6cXV4MTIzNQ".slice(0, 21) + "Q";
  function project(): string {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "chronicle-share-")));
    mkdirSync(join(cwd, "dist"));
    mkdirSync(join(cwd, "public"));
    mkdirSync(join(cwd, ".chronicle", "media"), { recursive: true });
    return cwd;
  }
  const options = (cwd: string, extra: object = {}) => ({ cwd, shareId: ID, publicMediaDir: join(cwd, ".chronicle", "media"), ...extra });

  it("is allowed only in a build, into dist-shares/<id>/site", () => {
    const cwd = project();
    expect(() => assertShareBuildOutDir(`dist-shares/${ID}/site`, options(cwd))).not.toThrow();
    expect(resolveAudience("share", false, `dist-shares/${ID}/site`, { shareId: ID })).toBe("share");
    expect(resolveAudience(" SHARE ", false, `dist-shares/${ID}/site`, { shareId: ID })).toBe("share");
    expect(() => resolveAudience("share", true, `dist-shares/${ID}/site`, { shareId: ID })).toThrow(/not for the dev server/);
  });

  it("refuses the public folder, another share's folder, the root and a parent or child of the site folder", () => {
    const cwd = project();
    for (const outDir of [
      "dist", "dist/", "public", undefined, "", "  ", "dist-full", "dist-shares", `dist-shares/${ID}`, `dist-shares/${ID}/site/x`,
      `dist-shares/${OTHER}/site`, `dist-shares/${ID}/site/..`, `dist-shares/${ID}/other`, `elsewhere/${ID}/site`,
    ]) {
      expect(() => assertShareBuildOutDir(outDir, options(cwd)), String(outDir)).toThrow(/CHRONICLE_AUDIENCE=share/);
    }
  });

  it("also takes the staging twin of the share's folder that pnpm share swaps in, and no other id's", () => {
    const cwd = project();
    expect(() => assertShareBuildOutDir(`dist-shares/${ID}.staging/site`, options(cwd))).not.toThrow();
    for (const outDir of [`dist-shares/${OTHER}.staging/site`, `dist-shares/${ID}.staging`, `dist-shares/${ID}.old/site`, `dist-shares/${ID}.staging/site/x`]) {
      expect(() => assertShareBuildOutDir(outDir, options(cwd)), outDir).toThrow(/CHRONICLE_AUDIENCE=share/);
    }
  });

  it("refuses a missing or malformed share id, however the folder looks", () => {
    const cwd = project();
    for (const shareId of [undefined, "", "short", ID.slice(0, 21) + "B", `${ID}x`]) {
      expect(() => assertShareBuildOutDir("dist-shares/x/site", options(cwd, { shareId })), String(shareId)).toThrow(/not a share id/);
    }
  });

  it("refuses a root that is, or lies inside, a published folder, and any link in the path", () => {
    const cwd = project();
    for (const root of ["dist/shares", "public/shares", ".chronicle/media/shares", "dist"]) {
      expect(() => assertShareBuildOutDir(`${root}/${ID}/site`, options(cwd, { sharesRoot: root })), root).toThrow(/published/);
    }
    mkdirSync(join(cwd, "real"));
    symlinkSync(join(cwd, "real"), join(cwd, "dist-shares"), "dir");
    expect(() => assertShareBuildOutDir(`dist-shares/${ID}/site`, options(cwd))).toThrow(/symbolic/);
    const cwd2 = project();
    symlinkSync(join(cwd2, "dist"), join(cwd2, "out"), "dir");
    expect(() => assertShareBuildOutDir(`out/${ID}/site`, options(cwd2, { sharesRoot: "out" }))).toThrow(/published/);
  });

  it("honours a configured root (the end-to-end preparation's)", () => {
    const cwd = project();
    expect(() => assertShareBuildOutDir(`.dist-e2e-shares/${ID}/site`, options(cwd, { sharesRoot: ".dist-e2e-shares" }))).not.toThrow();
    expect(() => assertShareBuildOutDir(`dist-shares/${ID}/site`, options(cwd, { sharesRoot: ".dist-e2e-shares" }))).toThrow(/CHRONICLE_AUDIENCE=share/);
  });

  it("never says the id in a refusal", () => {
    const cwd = project();
    for (const outDir of [`dist-shares/${ID}`, `dist-shares/${OTHER}/site`, `elsewhere/${ID}/site`, "dist"]) {
      try {
        assertShareBuildOutDir(outDir, options(cwd));
      } catch (error) {
        expect(String(error), outDir).not.toContain(ID);
        expect(String(error), outDir).not.toContain(OTHER);
      }
    }
  });

  it("does not make a full build any easier", () => {
    expect(() => resolveAudience("full", false, "dist-shares/x/site")).toThrow(/full/);
  });
});
