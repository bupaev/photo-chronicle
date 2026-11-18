import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DeployConfig } from "./config.ts";
import { LFTP_SETTINGS, describeOp, localPlaces, openCommand, parseListing, redact, renderOp, renderScript, runLftp } from "./lftp.ts";
import type { LocalPlaces } from "./lftp.ts";
import { buildSteps, pruneShareOps } from "./steps.ts";
import type { Op } from "./steps.ts";

const config: DeployConfig = { host: "203.0.113.7", user: "u1", docroot: "public_html", privateDir: "chronicle-private" };
const A = "AAAAAAAAAAAAAAAAAAAAAA";
const B = "BBBBBBBBBBBBBBBBBBBBBA";
const places = localPlaces("/work", { dist: "/work/dist", out: "/work/.chronicle", distShares: "/work/dist-shares", staging: "/work/.chronicle-private" });

describe("the script", () => {
  it("is FTPS-only with a verified chain, and logs nothing of its own", () => {
    for (const line of [
      "set ftp:ssl-force true", "set ftp:ssl-protect-data true", "set ftp:ssl-auth TLS",
      "set ssl:verify-certificate yes", "set ssl:check-hostname no", "set cmd:fail-exit true", "set xfer:log no",
    ]) expect(LFTP_SETTINGS).toContain(line);
    expect(LFTP_SETTINGS.join("\n")).not.toMatch(/ssl-allow|verify-certificate no|ssl-force (false|no)/);
  });

  it("opens with the password taken from the environment, not from the script", () => {
    expect(openCommand(config)).toBe('open --env-password -u "u1" -p 21 "203.0.113.7"');
    const script = renderScript(config, ["rm -f \"x\""]);
    expect(script).not.toMatch(/LFTP_PASSWORD|ftp:\/\//);
    expect(script.split("\n").at(-3)).toBe('rm -f "x"');
  });

  it("moves to the FTP root right after logging in, fatally even when failures are tolerated", () => {
    // The host logs in inside the docroot: relative paths must not resolve from there.
    for (const tolerate of [false, true]) {
      const lines = renderScript(config, ['rm -f "x"'], tolerate).split("\n");
      const open = lines.indexOf(openCommand(config));
      expect(lines[open + 1]).toBe("cd / || exit 9");
    }
  });

  it("can ignore failures for a step that may fail", () => {
    expect(renderScript(config, [], true)).toContain("set cmd:fail-exit false");
    expect(renderScript(config, [], true)).not.toContain("set cmd:fail-exit true");
  });
});

describe("renderOp", () => {
  const dry = { dryRun: false, verbose: false };
  it("renders each operation", () => {
    const ops: [Op, string][] = [
      [{ op: "mkdir", remote: "a/b" }, 'mkdir -p -f "a/b"'],
      [{ op: "mirror", local: { kind: "dist-dir", name: "photo" }, remote: "public_html/photo", delete: true, ignoreTime: false }, 'mirror -R --parallel=8 --no-perms --delete "/work/dist/photo" "public_html/photo"'],
      [{ op: "mirror", local: { kind: "chronicle-media" }, remote: "public_html/media", delete: false, ignoreTime: true }, 'mirror -R --parallel=8 --no-perms --ignore-time "/work/.chronicle/media" "public_html/media"'],
      [{ op: "put", local: { kind: "private-file", name: "gate.php" }, remote: "public_html/gate.php" }, 'put "/work/.chronicle-private/gate.php" -o "public_html/gate.php"'],
      [{ op: "put", local: { kind: "gate-file", name: "htaccess" }, remote: "public_html/.htaccess" }, 'put "/work/gate/htaccess" -o "public_html/.htaccess"'],
      [{ op: "rm", remote: "x/y", recursive: false }, 'rm -f "x/y"'],
      [{ op: "rm", remote: "x/y", recursive: true }, 'rm -r -f "x/y"'],
      [{ op: "mv", source: "a", target: "b" }, 'mv "a" "b"'],
      [{ op: "mv", source: "a", target: "b", soft: true }, 'mv "a" "b" || echo "  (not moved: not there, or not possible)"'],
      [{ op: "chmod", mode: "600", remote: "c" }, 'chmod 600 "c"'],
    ];
    for (const [op, text] of ops) expect(renderOp(op, places, dry)).toBe(text);
  });

  it("adds --dry-run and -v", () => {
    const op: Op = { op: "mirror", local: { kind: "dist-full" }, remote: "chronicle-private/site", delete: true, ignoreTime: false };
    expect(renderOp(op, places, { dryRun: true, verbose: true })).toBe('mirror -R --parallel=8 --no-perms --delete --dry-run -v "/work/dist-full" "chronicle-private/site"');
  });

  it("quotes, and refuses an unresolved prune", () => {
    expect(renderOp({ op: "mkdir", remote: 'a b"c' }, places, dry)).toBe('mkdir -p -f "a b\\"c"');
    expect(() => renderOp({ op: "prune-shares", keep: [] }, places, dry)).toThrow("resolved");
  });
});

describe("redact and parseListing", () => {
  it("hides share ids in paths, known ids anywhere, and the password", () => {
    const text = `mirror: dist-shares/x -> chronicle-private/shares/${A}.new; ${B} is one; pw=hunter2hunter2`;
    const out = redact(text, { shareIds: [B], password: "hunter2hunter2" });
    expect(out).toBe("mirror: dist-shares/x -> chronicle-private/shares/<share>; <share> is one; pw=***");
    expect(out).not.toContain(A);
  });

  it("leaves other text alone", () => {
    expect(redact("photo/AAAAAAAAAAAAAAAAAAAAAA/index.html")).toBe("photo/AAAAAAAAAAAAAAAAAAAAAA/index.html");
  });

  it("reads a listing", () => {
    expect(parseListing(`\n${A}/\nchronicle-private/shares/${B}\n.\n..\n  x.new  \n`)).toEqual([A, B, "x.new"]);
  });
});

const hasLftp = (() => {
  try {
    execFileSync("lftp", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** The whole step list against lftp's own `file:` protocol: no network, but the real mirror, put, rm and mv. */
describe.skipIf(!hasLftp)("the steps run by lftp on a local folder", () => {
  let root = "";
  let remote = "";
  let local: LocalPlaces;

  const write = async (path: string, text = "x") => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  };
  async function list(dir: string, prefix = ""): Promise<string[]> {
    const names: string[] = [];
    for (const entry of await readdir(join(dir, prefix), { withFileTypes: true }).catch(() => [])) {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      names.push(...(entry.isDirectory() ? await list(dir, path) : [path]));
    }
    return names.sort();
  }
  /** The same settings as a real run, with the remote host replaced by a folder. */
  function run(commands: string[], tolerate: boolean) {
    const settings = LFTP_SETTINGS.map((line) => (tolerate && line === "set cmd:fail-exit true" ? "set cmd:fail-exit false" : line));
    return runLftp([...settings, `open file://${remote}`, ...commands, "bye", ""].join("\n"), "unused");
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "deploy-test-"));
    remote = join(root, "remote");
    local = localPlaces(root, { dist: join(root, "dist"), out: join(root, ".chronicle"), distShares: join(root, "dist-shares"), staging: join(root, ".chronicle-private") });
    await mkdir(remote, { recursive: true });
    for (const [path, text] of [
      [join(local.dist, "index.html"), "new index"], [join(local.dist, "photo/a/index.html"), "a"], [join(local.dist, "data/search.json"), "[]"],
      [join(local.dist, "_astro/app.1.js"), "js"], [join(local.dist, "sitemap-index.xml"), "s"],
      [join(local.media, "2026/a.w1.aaaaaaaa.avif"), "m"], [join(local.mediaPrivate, "private/2026/p.avif"), "p"],
      [join(local.distFull, "index.html"), "full"], [join(local.distFull, "photo/p/index.html"), "private page"],
      [join(local.distShares, A, "site/index.html"), "share a"], [join(local.distShares, A, "media.json"), "{}"],
      [join(local.staging, "config.php"), "<?php"], [join(local.staging, "gate.php"), "<?php gate"], [join(local.staging, "users.json"), "{}"], [join(local.staging, "shares.json"), "{}"],
      [join(local.gate, "lib/handler.php"), "<?php"], [join(local.gate, "htaccess"), "rules"], [join(local.gate, "htaccess-immutable"), "immutable"],
      // what the host already has
      [join(remote, "public_html/photo/gone/index.html"), "stale page"], [join(remote, "public_html/media/2026/older.avif"), "older"],
      [join(remote, "public_html/_astro/old.js"), "old"], [join(remote, "public_html/.well-known/keep"), "keep"], [join(remote, "public_html/notes.txt"), "hosts own file"],
      [join(remote, "public_html/photo/hidden/index.html"), "was public"],
      [join(remote, `chronicle-private/shares/${B}/site/index.html`), "revoked share"], [join(remote, `chronicle-private/shares/${A}/site/old.html`), "old page of a live share"],
      [join(remote, "chronicle-private/shares/notes/readme"), "not ours"], [join(remote, "chronicle-private/media-private/private/2026/keep.avif"), "keep"],
      [join(remote, "chronicle-private/site/stale.html"), "stale"],
    ]) await write(path as string, text as string);
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("deploys: the right files in the right places and nothing in the wrong ones", async () => {
    const steps = buildSteps({
      config,
      dist: { dirs: ["_astro", "data", "photo"], files: ["index.html", "sitemap-index.xml"] },
      media: true,
      mediaPrivate: true,
      shareIds: [A],
      privateFiles: ["config.php", "users.json", "shares.json", "gate.php"],
      deleteNow: ["photo/hidden/index.html"],
      deleteLater: ["_astro/old.js"],
      moves: { toPrivate: [], toPublic: [] },
      removedRoutes: [],
    });
    for (const step of steps) {
      const ops = step.ops.flatMap((op) => (op.op === "prune-shares" ? pruneShareOps(config, parseListing(execFileSync("ls", [join(remote, "chronicle-private/shares")], { encoding: "utf8" })), op.keep) : [op]));
      const result = await run(ops.map((op) => renderOp(op, local, { dryRun: false, verbose: false })), step.tolerateFailure === true);
      if (!step.tolerateFailure) expect({ step: step.id, code: result.code, err: result.stderr }).toEqual({ step: step.id, code: 0, err: "" });
    }
    const files = await list(remote);
    expect(files).toEqual([
      "chronicle-private/config.php",
      "chronicle-private/gate/lib/handler.php",
      "chronicle-private/media-private/private/2026/keep.avif",
      "chronicle-private/media-private/private/2026/p.avif",
      "chronicle-private/shares.json",
      `chronicle-private/shares/${A}/media.json`,
      `chronicle-private/shares/${A}/site/index.html`,
      "chronicle-private/shares/notes/readme",
      "chronicle-private/site/index.html",
      "chronicle-private/site/photo/p/index.html",
      "chronicle-private/users.json",
      "public_html/.htaccess",
      "public_html/.well-known/keep",
      "public_html/_astro/.htaccess",
      "public_html/_astro/app.1.js",
      "public_html/data/search.json",
      "public_html/gate.php",
      "public_html/index.html",
      "public_html/media/.htaccess",
      "public_html/media/2026/a.w1.aaaaaaaa.avif",
      "public_html/media/2026/older.avif",
      "public_html/notes.txt",
      "public_html/photo/a/index.html",
      "public_html/sitemap-index.xml",
    ]);
    // What must never be in the docroot.
    expect(files.filter((file) => file.startsWith("public_html/") && /private|users\.json|shares|config\.php|full/.test(file))).toEqual([]);
    expect(await readFile(join(remote, "public_html/index.html"), "utf8")).toBe("new index");
    expect(await readFile(join(remote, "public_html/media/.htaccess"), "utf8")).toBe("immutable");
    expect(await readFile(join(remote, "public_html/.htaccess"), "utf8")).toBe("rules");
    expect((await stat(join(remote, "chronicle-private"))).mode & 0o777).toBe(0o700);
    expect((await stat(join(remote, "chronicle-private/users.json"))).mode & 0o777).toBe(0o600);
    expect((await stat(join(remote, "public_html/gate.php"))).mode & 0o777).toBe(0o644);
  });
  it("moves media between the two sides, and removes the public copy even when the move fails", async () => {
    const R1 = "2026/m1.w800.aaaaaaaa.avif"; // public -> private, on the server
    const R2 = "2026/m2.w800.bbbbbbbb.avif"; // public -> private, NOT on the server: the move fails
    const R3 = "2027/m3.w800.cccccccc.avif"; // private -> public, into a year folder that does not exist yet
    const R4 = "2026/m4.w800.dddddddd.avif"; // private -> public, NOT on the server: falls back to the upload
    for (const [path, text] of [
      [join(remote, `public_html/media/${R1}`), "m1 public"], [join(remote, `chronicle-private/media-private/${R3}`), "m3 private"],
      [join(local.mediaPrivate, R1), "m1 LOCAL!"], [join(local.mediaPrivate, R2), "m2"], [join(local.media, R3), "m3 LOCAL!!"], [join(local.media, R4), "m4"],
    ]) await write(path as string, text as string);
    const steps = buildSteps({
      config,
      dist: { dirs: ["photo"], files: ["index.html"] },
      media: true,
      mediaPrivate: true,
      shareIds: [],
      privateFiles: ["config.php", "gate.php"],
      deleteNow: [`media/${R1}`, `media/${R2}`],
      deleteLater: [],
      moves: { toPrivate: [R1, R2], toPublic: [R3, R4] },
      removedRoutes: [],
    });
    for (const step of steps.filter((candidate) => ["delete-now", "media-moves", "private-media", "public-media"].includes(candidate.id))) {
      const result = await run(step.ops.map((op) => renderOp(op, local, { dryRun: false, verbose: false })), false);
      expect({ step: step.id, code: result.code }).toEqual({ step: step.id, code: 0 });
    }
    const files = await list(remote);
    expect(files).not.toContain(`public_html/media/${R1}`);
    expect(files).not.toContain(`public_html/media/${R2}`);
    expect(await readFile(join(remote, `chronicle-private/media-private/${R1}`), "utf8")).toBe("m1 public"); // moved, not re-uploaded
    expect(await readFile(join(remote, `chronicle-private/media-private/${R2}`), "utf8")).toBe("m2"); // the fallback upload
    expect(await readFile(join(remote, `public_html/media/${R3}`), "utf8")).toBe("m3 private"); // moved, not re-uploaded
    expect(await readFile(join(remote, `public_html/media/${R4}`), "utf8")).toBe("m4"); // the fallback upload
    expect(files).not.toContain(`chronicle-private/media-private/${R3}`);
    expect(files).not.toContain(`chronicle-private/media-private/${R4}`);
  });
});

describe("describeOp", () => {
  it("says what an operation does, without local absolute paths", () => {
    expect(describeOp({ op: "mirror", local: { kind: "dist-dir", name: "data" }, remote: "public_html/data", delete: true, ignoreTime: false })).toBe(
      "mirror dist/data -> public_html/data (with deletion of what is not local)",
    );
    expect(describeOp({ op: "mirror", local: { kind: "chronicle-media" }, remote: "public_html/media", delete: false, ignoreTime: true })).toBe(
      "mirror .chronicle/media -> public_html/media (add only)",
    );
    expect(describeOp({ op: "prune-shares", keep: [A] })).toContain("1 live share(s)");
  });
});
