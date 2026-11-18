import { execFileSync, spawn } from "node:child_process";
import { closeSync, openSync, writeSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DeployConfig } from "./config.ts";
import { describeOp, isAuthFailure, lftpSettings, localPlaces, openCommand, parseListing, redact, renderOp, startLftp } from "./lftp.ts";
import type { LocalPlaces } from "./lftp.ts";
import { buildSteps, pruneShareOps } from "./steps.ts";
import type { Op } from "./steps.ts";

const config: DeployConfig = { host: "203.0.113.7", user: "u1", docroot: "public_html", privateDir: "chronicle-private", parallel: 3 };
const A = "AAAAAAAAAAAAAAAAAAAAAA";
const B = "BBBBBBBBBBBBBBBBBBBBBA";
const places = localPlaces("/work", { dist: "/work/dist", out: "/work/.chronicle", distShares: "/work/dist-shares", staging: "/work/.chronicle-private" });

describe("the settings", () => {
  const settings = lftpSettings(3);
  it("are FTPS-only with a verified chain, and log nothing of their own", () => {
    for (const line of [
      "set ftp:ssl-force true", "set ftp:ssl-protect-data true", "set ftp:ssl-auth TLS",
      "set ssl:verify-certificate yes", "set ssl:check-hostname no", "set cmd:fail-exit true", "set xfer:log no",
    ]) expect(settings).toContain(line);
    expect(settings.join("\n")).not.toMatch(/ssl-allow|verify-certificate no|ssl-force (false|no)/);
  });

  it("never retry a login or an operation, and never open more connections than the transfers use", () => {
    expect(settings).toContain("set net:max-retries 1"); // lftp: 1 means no retries, 0 unlimited
    expect(settings).toContain("set net:persist-retries 0");
    expect(settings).toContain('set ftp:retry-530 "a^b"');
    expect(settings).toContain('set ftp:retry-530-anonymous "a^b"');
    expect(lftpSettings(2)).toContain("set net:connection-limit 2");
    expect(lftpSettings(4)).toContain("set net:connection-limit 4");
    expect(settings.find((line) => line.startsWith("set net:timeout"))).toBe("set net:timeout 20");
  });

  it("upload through a temporary name, so a partial file never has its real name", () => {
    expect(settings).toContain("set xfer:use-temp-file yes");
    expect(settings).toContain("set xfer:temp-file-name .in.*");
  });

  it("opens with the password taken from the environment, not from the script", () => {
    expect(openCommand(config)).toBe('open --env-password -u "u1" -p 21 "203.0.113.7"');
    expect([...settings, openCommand(config)].join("\n")).not.toMatch(/LFTP_PASSWORD|ftp:\/\//);
  });

  it("tells a refused login from a network failure", () => {
    expect(isAuthFailure("cd: Login failed: 530 Login authentication failed")).toBe(true);
    expect(isAuthFailure("cd: Fatal error: Certificate verification: Not trusted")).toBe(false);
    expect(isAuthFailure("cd: Connection timed out")).toBe(false);
  });
});

describe("renderOp", () => {
  const dry = { dryRun: false, verbose: false, parallel: 3 };
  it("renders each operation", () => {
    const ops: [Op, string][] = [
      [{ op: "mkdir", remote: "a/b" }, 'mkdir -p -f "a/b"'],
      [{ op: "mirror", local: { kind: "dist-dir", name: "photo" }, remote: "public_html/photo", delete: true, ignoreTime: false }, 'mirror -R --parallel=3 --no-perms --delete "/work/dist/photo" "public_html/photo"'],
      [{ op: "mirror", local: { kind: "chronicle-media" }, remote: "public_html/media", delete: false, ignoreTime: true }, 'mirror -R --parallel=3 --no-perms --ignore-time "/work/.chronicle/media" "public_html/media"'],
      [{ op: "put", local: { kind: "private-file", name: "gate.php" }, remote: "public_html/gate.php" }, 'put "/work/.chronicle-private/gate.php" -o "public_html/gate.php"'],
      [{ op: "put", local: { kind: "gate-file", name: "htaccess" }, remote: "public_html/.htaccess" }, 'put "/work/gate/htaccess" -o "public_html/.htaccess"'],
      [{ op: "rm", remote: "x/y", recursive: false }, 'rm -f "x/y"'],
      [{ op: "rm", remote: "x/y", recursive: true }, 'rm -r -f "x/y"'],
      [{ op: "mv", source: "a", target: "b" }, 'mv "a" "b"'],
      [{ op: "mv", source: "a", target: "b", soft: true }, '(mv "a" "b" || echo "  (not moved: not there, or not possible)")'],
      [{ op: "chmod", mode: "600", remote: "c" }, 'chmod 600 "c"'],
      [{ op: "rm-temp", remote: "public_html/media" }, '(glob -f rm -f "public_html/media/*/.in.*" || echo "  (no temporary leftovers)") && (glob -f rm -f "public_html/media/u/*/*/.in.*" || echo "  (no temporary leftovers)")'],
    ];
    for (const [op, text] of ops) expect(renderOp(op, places, dry)).toBe(text);
  });

  it("adds --dry-run and -v", () => {
    const op: Op = { op: "mirror", local: { kind: "dist-full" }, remote: "chronicle-private/site", delete: true, ignoreTime: false };
    expect(renderOp(op, places, { dryRun: true, verbose: true, parallel: 3 })).toBe('mirror -R --parallel=3 --no-perms --delete --dry-run -v "/work/dist-full" "chronicle-private/site"');
  });

  it("uses the configured parallelism", () => {
    const op: Op = { op: "mirror", local: { kind: "dist-full" }, remote: "x", delete: false, ignoreTime: false };
    expect(renderOp(op, places, { ...dry, parallel: 1 })).toContain("--parallel=1 ");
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
  /**
   * One session like a real deploy, with the remote host replaced by a folder; `run` is one step. Like
   * the real host, the session starts INSIDE the docroot: every step must still resolve from the root.
   */
  function session() {
    return startLftp(config, "unused", 3, { open: `open file:${join(remote, "public_html")}`, root: remote });
  }
  async function runStep(lftp: ReturnType<typeof session>, commands: string[], tolerate: boolean) {
    const result = await lftp.run(commands);
    return { code: result.ok || tolerate ? 0 : 1, stderr: result.ok ? "" : result.output };
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "deploy-test-"));
    remote = join(root, "remote");
    local = localPlaces(root, { dist: join(root, "dist"), out: join(root, ".chronicle"), distShares: join(root, "dist-shares"), staging: join(root, ".chronicle-private") });
    await mkdir(remote, { recursive: true });
    for (const [path, text] of [
      [join(local.dist, "index.html"), "new index"], [join(local.dist, "photo/a/index.html"), "a"], [join(local.dist, "data/search.json"), "[]"],
      [join(local.dist, "_astro/app.1.js"), "js"], [join(local.dist, "sitemap-index.xml"), "s"],
      [join(local.media, "2026/a.w1.aaaaaaaa.avif"), "m"], [join(local.mediaPrivate, "2026/p.avif"), "p"],
      [join(local.distFull, "index.html"), "full"], [join(local.distFull, "photo/p/index.html"), "private page"],
      [join(local.distShares, A, "site/index.html"), "share a"], [join(local.distShares, A, "media.json"), "{}"],
      [join(local.staging, "config.php"), "<?php"], [join(local.staging, "gate.php"), "<?php gate"], [join(local.staging, "users.json"), "{}"], [join(local.staging, "shares.json"), "{}"],
      [join(local.gate, "lib/handler.php"), "<?php"], [join(local.gate, "htaccess"), "rules"], [join(local.gate, "htaccess-immutable"), "immutable"],
      // what the host already has
      [join(remote, "public_html/photo/gone/index.html"), "stale page"], [join(remote, "public_html/media/2026/older.avif"), "older"],
      [join(remote, "public_html/_astro/old.js"), "old"], [join(remote, "public_html/.well-known/keep"), "keep"], [join(remote, "public_html/notes.txt"), "hosts own file"],
      [join(remote, "public_html/photo/hidden/index.html"), "was public"],
      [join(remote, `chronicle-private/shares/${B}/site/index.html`), "revoked share"], [join(remote, `chronicle-private/shares/${A}/site/old.html`), "old page of a live share"],
      [join(remote, "chronicle-private/shares/notes/readme"), "not ours"], [join(remote, "chronicle-private/media-private/2026/keep.avif"), "keep"],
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
    const lftp = session();
    expect(await lftp.login()).toEqual({ ok: true });
    for (const step of steps) {
      const ops = step.ops.flatMap((op) => (op.op === "prune-shares" ? pruneShareOps(config, parseListing(execFileSync("ls", [join(remote, "chronicle-private/shares")], { encoding: "utf8" })), op.keep) : [op]));
      const result = await runStep(lftp, ops.map((op) => renderOp(op, local, { dryRun: false, verbose: false, parallel: 3 })), step.tolerateFailure === true);
      if (!step.tolerateFailure) expect({ step: step.id, code: result.code, err: result.stderr }).toEqual({ step: step.id, code: 0, err: "" });
    }
    expect(await lftp.close()).toBe(0);
    const files = await list(remote);
    expect(files).toEqual([
      "chronicle-private/config.php",
      "chronicle-private/gate/lib/handler.php",
      "chronicle-private/media-private/2026/keep.avif",
      "chronicle-private/media-private/2026/p.avif",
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
    const lftp = session();
    expect(await lftp.login()).toEqual({ ok: true });
    for (const step of steps.filter((candidate) => ["delete-now", "media-moves", "private-media", "public-media"].includes(candidate.id))) {
      const result = await runStep(lftp, step.ops.map((op) => renderOp(op, local, { dryRun: false, verbose: false, parallel: 3 })), false);
      expect({ step: step.id, code: result.code }).toEqual({ step: step.id, code: 0 });
    }
    await lftp.close();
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

/** The single session: one process, one login, a verdict per step. */
describe.skipIf(!hasLftp)("the lftp session", () => {
  let root = "";
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "session-test-"));
    await mkdir(join(root, "r"), { recursive: true });
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const start = (remote = join(root, "r")) => startLftp(config, "unused", 3, { open: `open file:${remote}`, root: remote });

  it("runs many steps in one process: a failing step says so, a tolerant one does not stop the session, and the output is per step", async () => {
    const lftp = start();
    expect(await lftp.login()).toEqual({ ok: true });
    const lines: string[] = [];
    const first = await lftp.run(['mkdir -p -f "a/b"', 'echo "one"'], (line) => lines.push(line));
    expect(first).toEqual({ ok: true, output: "one", exited: false });
    expect(lines).toEqual(["one"]);
    const failed = await lftp.run(['mkdir -p -f "c"', 'rm "nothing"', 'mkdir -p -f "not-made"']);
    expect(failed.ok).toBe(false);
    expect(failed.exited).toBe(false);
    expect(failed.output).toContain("Access failed");
    // The commands after the failed one did not run, and the next step still can.
    expect(await readdir(join(root, "r")).then((names) => names.sort())).toEqual(["a", "c"]);
    const soft = await lftp.run(['(mv "nope" "nowhere" || echo "soft")', 'mkdir -p -f "d"']);
    expect(soft.ok).toBe(true);
    expect(soft.output).toContain("soft");
    expect(await lftp.run([])).toEqual({ ok: true, output: "", exited: false });
    expect(await lftp.close()).toBe(0);
    expect(await readdir(join(root, "r")).then((names) => names.sort())).toEqual(["a", "c", "d"]);
  });

  it("uploads a video and its sprite under their final names, with no temporary name left behind", async () => {
    const source = join(root, "src");
    const name = "2026/clip-1.video.abcd1234.mp4";
    const sprite = "2026/clip-1.sprite.abcd1234.jpg";
    const bytes = Buffer.alloc(3_000_000, 7);
    await mkdir(join(source, "2026"), { recursive: true });
    await writeFile(join(source, name), bytes);
    await writeFile(join(source, sprite), "sprite");
    const remote = join(root, "upload");
    await mkdir(join(remote, "media"), { recursive: true });
    const lftp = start(remote);
    expect(await lftp.login()).toEqual({ ok: true });
    // `lftpSettings` is what the deploy sends first, so the temporary-name rule is the one in force.
    const settings = lftpSettings(3);
    const mirrored = await lftp.run([...settings.filter((line) => line.startsWith("set xfer:")), `mirror -R --parallel=2 --no-perms --ignore-time "${source}" "media"`]);
    expect(mirrored.ok).toBe(true);
    expect(await lftp.close()).toBe(0);
    const names: string[] = [];
    for (const entry of await readdir(join(remote, "media/2026"))) names.push(entry);
    expect(names.sort()).toEqual(["clip-1.sprite.abcd1234.jpg", "clip-1.video.abcd1234.mp4"]);
    expect((await readFile(join(remote, "media", name))).equals(bytes)).toBe(true);
  });

  it("never shows a partial upload under its real name, and the next deploy completes it and sweeps the leftover", async () => {
    // The source is a FIFO that delivers some bytes and then stalls, so lftp is in the middle of the transfer when it is killed.
    const fifoDir = join(root, "fifo");
    await mkdir(fifoDir, { recursive: true });
    const fifo = join(fifoDir, "clip-1.video.abcd1234.mp4");
    execFileSync("mkfifo", [fifo]);
    const remote = join(root, "interrupted");
    const year = join(remote, "media/2026");
    await mkdir(year, { recursive: true });
    const writer = openSync(fifo, "r+"); // read-write: opening a FIFO this way does not wait for a reader
    const script = [...lftpSettings(3).filter((line) => line.startsWith("set xfer:")), `open file:${remote}`, `put "${fifo}" -o "media/2026/clip-1.video.abcd1234.mp4"`].join("; ");
    const child = spawn("lftp", ["--norc", "-c", script], { stdio: "ignore" });
    const closed = new Promise<void>((done) => child.on("close", () => done()));
    try {
      writeSync(writer, Buffer.alloc(200_000, 1));
      // Wait until the temporary file has the bytes (polling, no fixed wait).
      const deadline = Date.now() + 10_000;
      let partial = 0;
      while (partial === 0 && Date.now() < deadline) {
        partial = await stat(join(year, ".in.clip-1.video.abcd1234.mp4")).then((info) => info.size, () => 0);
        if (partial === 0) await new Promise((resume) => setTimeout(resume, 20));
      }
      expect(partial).toBeGreaterThan(0);
      expect(await readdir(year)).toEqual([".in.clip-1.video.abcd1234.mp4"]); // never the real name while the transfer runs
      child.kill("SIGKILL"); // the interruption
      await closed;
    } finally {
      closeSync(writer);
      child.kill("SIGKILL");
    }
    expect(await readdir(year)).toEqual([".in.clip-1.video.abcd1234.mp4"]); // still no real name after the interruption

    // The next deploy: the cleanup removes the leftover (and only `.in.*` names), then the mirror brings the whole file.
    const source = join(root, "src2");
    const bytes = Buffer.alloc(300_000, 9);
    await mkdir(join(source, "2026"), { recursive: true });
    await writeFile(join(source, "2026/clip-1.video.abcd1234.mp4"), bytes);
    await mkdir(join(remote, "media/u/SLUGSLUGSLUGSLUGSLUGSL/2026"), { recursive: true });
    await writeFile(join(remote, "media/u/SLUGSLUGSLUGSLUGSLUGSL/2026/.in.other.mp4"), "x");
    await writeFile(join(remote, "media/u/SLUGSLUGSLUGSLUGSLUGSL/2026/keep.mp4"), "x");
    await writeFile(join(year, "in.not-a-temp"), "x");
    await writeFile(join(year, "plain.mp4"), "x");
    await writeFile(join(remote, "media/.in.top-level"), "x"); // not in a year folder: outside the cleanup
    const lftp = start(remote);
    expect(await lftp.login()).toEqual({ ok: true });
    const settings = lftpSettings(3).filter((line) => line.startsWith("set xfer:"));
    const sweep = renderOp({ op: "rm-temp", remote: "media" }, places, { dryRun: false, verbose: false, parallel: 2 });
    const swept = await lftp.run([...settings, sweep, `mirror -R --parallel=2 --no-perms --ignore-time "${source}" "media"`]);
    expect(swept.ok).toBe(true);
    // Nothing left to sweep is fine too (the second run of the same step).
    const again = await lftp.run([sweep]);
    expect(again.ok).toBe(true);
    expect(again.output).toContain("no temporary leftovers");
    expect(await lftp.close()).toBe(0);
    expect((await readdir(year)).sort()).toEqual(["clip-1.video.abcd1234.mp4", "in.not-a-temp", "plain.mp4"]);
    expect((await readFile(join(year, "clip-1.video.abcd1234.mp4"))).equals(bytes)).toBe(true);
    expect((await readdir(join(remote, "media/u/SLUGSLUGSLUGSLUGSLUGSL/2026"))).sort()).toEqual(["keep.mp4"]);
    expect(await readdir(join(remote, "media"))).toContain(".in.top-level");
  });

  it("reports a root it cannot reach as a failed login, without retrying", async () => {
    const lftp = start(join(root, "missing"));
    const login = await lftp.login();
    expect(login.ok).toBe(false);
    expect(login).toMatchObject({ kind: "unreachable" });
    await lftp.close();
  });

  it("reports a session that has ended instead of hanging", async () => {
    const lftp = start();
    await lftp.login();
    expect(await lftp.close()).toBe(0);
    expect(await lftp.run(['echo "after"'])).toEqual({ ok: false, output: "", exited: true });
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
