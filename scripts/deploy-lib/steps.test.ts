import { describe, expect, it } from "vitest";
import type { DeployConfig } from "./config.ts";
import type { ChronicleIndex } from "../../src/lib/schema.ts";
import { emptyLater, mergeLater, reclassifyLater } from "./later.ts";
import { buildSteps, checkSteps, pruneShareOps } from "./steps.ts";
import type { DeployInput, Op, Step } from "./steps.ts";

const config: DeployConfig = { host: "203.0.113.7", user: "u1", docroot: "public_html", privateDir: "chronicle-private", parallel: 3 };
const A = "AAAAAAAAAAAAAAAAAAAAAA";
const B = "BBBBBBBBBBBBBBBBBBBBBA";

const input: DeployInput = {
  config,
  dist: { dirs: ["_astro", "data", "photo", "album", "story", "albums", "stories", "search", "map", "login", "u", ".well-known", "media"], files: ["index.html", "sitemap-index.xml", "robots.txt", "sitemap-0.xml", "favicon.svg", ".DS_Store"] },
  media: true,
  mediaPrivate: true,
  shareIds: [A, B],
  privateFiles: ["config.php", "users.json", "shares.json", "gate.php"],
  deleteNow: ["photo/old/index.html", "media/2026/old.w1.aaaaaaaa.avif"],
  deleteLater: ["_astro/old.js"],
  moves: { toPrivate: [], toPublic: [] },
  removedRoutes: [],
};

const ops = (steps: Step[]) => steps.flatMap((step) => step.ops);
const ids = (steps: Step[]) => steps.map((step) => step.id);

describe("buildSteps: the order of docs/publishing.md", () => {
  const steps = buildSteps(input);

  it("deletes for privacy first, uploads the public media and assets before the full site and the shares, the pages and the gate last", () => {
    expect(ids(steps)).toEqual([
      "delete-now", "prune-shares",
      "private-root", "public-media", "public-assets",
      "private-media", "private-site", "private-share-1", "private-share-2", "private-gate", "private-files",
      "public-pages", "public-gate",
      "permissions-state", "delete-later",
    ]);
  });

  it("removes the privacy deletions from the docroot and nothing else", () => {
    expect(steps[0]?.ops).toEqual([
      { op: "rm", remote: "public_html/photo/old/index.html", recursive: false },
      { op: "rm", remote: "public_html/media/2026/old.w1.aaaaaaaa.avif", recursive: false },
    ]);
  });

  it("uploads each share to <id>.new, then swaps with two renames and removes the old copy last", () => {
    expect(steps.find((step) => step.id === "private-share-2")?.ops).toEqual([
      { op: "mirror", local: { kind: "dist-share", id: B }, remote: `chronicle-private/shares/${B}.new`, delete: true, ignoreTime: false },
      { op: "mv", source: `chronicle-private/shares/${B}`, target: `chronicle-private/shares/${B}.old`, soft: true },
      { op: "mv", source: `chronicle-private/shares/${B}.new`, target: `chronicle-private/shares/${B}` },
      { op: "rm", remote: `chronicle-private/shares/${B}.old`, recursive: true },
    ]);
  });

  it("uploads the private files after the share builds, each closed right after it is put", () => {
    const ops2 = steps.find((step) => step.id === "private-files")?.ops.map((op) => (op.op === "put" ? `put ${op.remote}` : op.op === "chmod" ? `chmod ${op.mode} ${op.remote}` : ""));
    expect(ops2).toEqual([
      "put chronicle-private/config.php", "chmod 600 chronicle-private/config.php",
      "put chronicle-private/users.json", "chmod 600 chronicle-private/users.json",
      "put chronicle-private/shares.json", "chmod 600 chronicle-private/shares.json",
    ]);
  });

  it("closes the private folder (700) before anything goes into it, and its media before they are mirrored", () => {
    expect(steps.find((step) => step.id === "private-root")?.ops).toEqual([
      { op: "mkdir", remote: "chronicle-private" },
      { op: "chmod", mode: "700", remote: "chronicle-private" },
      { op: "mkdir", remote: "chronicle-private/shares" },
    ]);
    expect(steps.find((step) => step.id === "private-media")?.ops.slice(0, 2)).toEqual([
      { op: "mkdir", remote: "chronicle-private/media-private" },
      { op: "chmod", mode: "700", remote: "chronicle-private/media-private" },
    ]);
  });

  it("orders the pages: detail pages, data, index pages, then the files of the top level with the sitemap last", () => {
    const pages = steps.find((step) => step.id === "public-pages")?.ops.map((op) => (op.op === "mirror" || op.op === "put" ? op.remote : ""));
    expect(pages).toEqual([
      "public_html/photo", "public_html/album", "public_html/story", "public_html/u", "public_html/data",
      "public_html/albums", "public_html/login", "public_html/map", "public_html/search", "public_html/stories",
      "public_html/favicon.svg", "public_html/index.html", "public_html/robots.txt",
      "public_html/sitemap-0.xml", "public_html/sitemap-index.xml",
    ]);
  });

  it("mirrors with deletion only inside the page folders, never media or _astro", () => {
    const deleting = ops(steps).filter((op): op is Extract<Op, { op: "mirror" }> => op.op === "mirror" && op.delete).map((op) => op.remote);
    expect(deleting).toEqual([
      "chronicle-private/site", `chronicle-private/shares/${A}.new`, `chronicle-private/shares/${B}.new`, "chronicle-private/gate/lib",
      "public_html/photo", "public_html/album", "public_html/story", "public_html/u", "public_html/data",
      "public_html/albums", "public_html/login", "public_html/map", "public_html/search", "public_html/stories",
    ]);
  });

  it("puts gate.php (then 644) and .htaccess last on the public side", () => {
    expect(ops(steps.filter((step) => step.id === "public-gate"))).toEqual([
      { op: "put", local: { kind: "private-file", name: "gate.php" }, remote: "public_html/gate.php" },
      { op: "chmod", mode: "644", remote: "public_html/gate.php" },
      { op: "put", local: { kind: "gate-file", name: "htaccess" }, remote: "public_html/.htaccess" },
    ]);
    expect(steps.find((step) => step.id === "permissions-state")).toMatchObject({ tolerateFailure: true });
  });

  it("adds the cache rules to media/ and _astro/", () => {
    const puts = ops(steps).filter((op) => op.op === "put" && op.local.kind === "gate-file" && op.local.name === "htaccess-immutable");
    expect(puts.map((op) => (op.op === "put" ? op.remote : ""))).toEqual(["public_html/media/.htaccess", "public_html/_astro/.htaccess"]);
  });

  it("skips what is not there and keeps the rest", () => {
    const small = buildSteps({
      ...input, media: false, mediaPrivate: false, shareIds: [], deleteNow: [], deleteLater: [],
      privateFiles: ["config.php", "gate.php"], dist: { dirs: ["photo"], files: ["index.html"] },
    });
    expect(ids(small)).toEqual(["private-root", "private-site", "private-gate", "private-files", "public-pages", "public-gate", "permissions-state"]);
    expect(ops(small).filter((op) => op.op === "chmod").map((op) => (op.op === "chmod" ? op.remote : ""))).toEqual([
      "chronicle-private", "chronicle-private/config.php", "public_html/gate.php", "chronicle-private/state",
    ]);
  });

  it("does not prune share folders when shares.json is not local: the live list is unknown", () => {
    const steps2 = buildSteps({ ...input, privateFiles: ["config.php", "gate.php"] });
    expect(ids(steps2)).not.toContain("prune-shares");
  });

  it("works with other folder names", () => {
    const custom = buildSteps({ ...input, config: { ...config, docroot: "domains/x/public_html", privateDir: "priv" } });
    expect(checkSteps(custom, { ...config, docroot: "domains/x/public_html", privateDir: "priv" })).toEqual([]);
    expect(ops(custom).some((op) => op.op === "put" && op.remote === "domains/x/public_html/gate.php")).toBe(true);
  });
});

describe("buildSteps: media that changes side", () => {
  const R1 = "2026/a.w800.aaaaaaaa.avif";
  const R2 = "2026/b.w800.bbbbbbbb.avif";
  const steps = buildSteps({ ...input, deleteNow: ["photo/old/index.html"], moves: { toPrivate: [R1], toPublic: [R2] }, deleteLater: ["media-private/2026/c.w1.cccccccc.avif", "_astro/old.js"] });

  it("moves a public file to the private media in the privacy step, then removes the public path whether or not the move worked", () => {
    expect(steps[0]?.id).toBe("delete-now");
    expect(steps[0]?.ops).toEqual([
      { op: "mkdir", remote: "chronicle-private/media-private/2026" },
      { op: "mv", source: `public_html/media/${R1}`, target: `chronicle-private/media-private/${R1}`, soft: true },
      { op: "rm", remote: "public_html/photo/old/index.html", recursive: false },
      { op: "rm", remote: `public_html/media/${R1}`, recursive: false },
    ]);
  });

  it("removes the public path of a move even when the plan did not list it", () => {
    const only = buildSteps({ ...input, deleteNow: [], deleteLater: [], moves: { toPrivate: [R1], toPublic: [] } });
    expect(only[0]?.ops.at(-1)).toEqual({ op: "rm", remote: `public_html/media/${R1}`, recursive: false });
  });

  it("moves a private file to the public media before the mirrors, and drops the private copy", () => {
    const at = steps.findIndex((step) => step.id === "media-moves");
    expect(at).toBeGreaterThan(steps.findIndex((step) => step.id === "private-root"));
    expect(at).toBeLessThan(steps.findIndex((step) => step.id === "private-media"));
    expect(steps[at]?.ops).toEqual([
      { op: "mkdir", remote: "public_html/media/2026" },
      { op: "mv", source: `chronicle-private/media-private/${R2}`, target: `public_html/media/${R2}`, soft: true },
      { op: "rm", remote: `chronicle-private/media-private/${R2}`, recursive: false },
    ]);
  });

  it("removes waiting private media from the private folder and assets from the docroot", () => {
    expect(steps.at(-1)?.ops).toEqual([
      { op: "rm", remote: "chronicle-private/media-private/2026/c.w1.cccccccc.avif", recursive: false },
      { op: "rm", remote: "public_html/_astro/old.js", recursive: false },
    ]);
  });

  it("passes the rules", () => {
    expect(checkSteps(steps, config)).toEqual([]);
  });
});

describe("checkSteps: media moves and private removals", () => {
  const check = (op: Op) => checkSteps([{ id: "t", title: "t", ops: [op] }], config);
  const rel = "2026/a.w800.aaaaaaaa.avif";
  it("allows a move only between the two media folders with the same media file path", () => {
    expect(check({ op: "mv", source: `public_html/media/${rel}`, target: `chronicle-private/media-private/${rel}` })).toEqual([]);
    expect(check({ op: "mv", source: `chronicle-private/media-private/${rel}`, target: `public_html/media/${rel}` })).toEqual([]);
    expect(check({ op: "mv", source: `public_html/media/${rel}`, target: "chronicle-private/media-private/2026/other.w800.aaaaaaaa.avif" })).not.toEqual([]);
    expect(check({ op: "mv", source: `public_html/media/${rel}`, target: `public_html/media/2027/a.w800.aaaaaaaa.avif` })).not.toEqual([]);
    expect(check({ op: "mv", source: "public_html/media/2026/a.txt", target: "chronicle-private/media-private/2026/a.txt" })).not.toEqual([]);
    expect(check({ op: "mv", source: "public_html/media/2026", target: "chronicle-private/media-private/2026" })).not.toEqual([]);
    expect(check({ op: "mv", source: "public_html/photo/a.w800.aaaaaaaa.avif", target: "chronicle-private/media-private/a.w800.aaaaaaaa.avif" })).not.toEqual([]);
    expect(check({ op: "mv", source: `public_html/media/${rel}`, target: `chronicle-private/site/${rel}` })).not.toEqual([]);
  });

  it("allows removing single media files from media-private/ and nothing else in the private folder", () => {
    expect(check({ op: "rm", remote: `chronicle-private/media-private/${rel}`, recursive: false })).toEqual([]);
    for (const remote of ["chronicle-private/media-private", "chronicle-private/media-private/2026", "chronicle-private/media-private/2026/a.txt",
      "chronicle-private/media-private/a.w1.aaaaaaaa.avif", "chronicle-private/config.php", "chronicle-private/users.json", "chronicle-private/site/index.html"]) {
      expect(check({ op: "rm", remote, recursive: false }), remote).not.toEqual([]);
    }
    expect(check({ op: "rm", remote: "chronicle-private/media-private/2026", recursive: true })).not.toEqual([]);
  });
});

describe("buildSteps: removed route folders", () => {
  it("removes a top-level folder the build no longer has, in the pages step", () => {
    const steps = buildSteps({ ...input, removedRoutes: ["u", "media", "_astro", ".well-known", "site", "x y"] });
    expect(steps.find((step) => step.id === "public-pages")?.ops.at(-1)).toEqual({ op: "rm", remote: "public_html/u", recursive: true });
    expect(ops(steps).filter((op) => op.op === "rm" && op.recursive && op.remote.startsWith("public_html/"))).toHaveLength(1);
    expect(checkSteps(steps, config)).toEqual([]);
  });

  it("allows a recursive removal only of a plain page folder directly in the docroot", () => {
    const check = (remote: string) => checkSteps([{ id: "t", title: "t", ops: [{ op: "rm", remote, recursive: true }] }], config);
    expect(check("public_html/u")).toEqual([]);
    for (const remote of ["public_html", "public_html/media", "public_html/_astro", "public_html/u/x", "public_html/.well-known", "public_html/gate"]) expect(check(remote), remote).not.toEqual([]);
  });
});

describe("buildSteps: refusals", () => {
  it("needs config.php and gate.php", () => {
    expect(() => buildSteps({ ...input, privateFiles: ["users.json"] })).toThrow("gate:config");
  });

  it.each(["dist-full", "dist-shares", "media-private", "state", "shares", "users.json", "config.php", "x.php"])("refuses %s at the top of dist/", (name) => {
    expect(() => buildSteps({ ...input, dist: { dirs: [name], files: [] } })).toThrow("dist/ has");
    expect(() => buildSteps({ ...input, dist: { dirs: [], files: [name] } })).toThrow("dist/ has");
  });

  it("refuses an unusual file name in dist/", () => {
    expect(() => buildSteps({ ...input, dist: { dirs: ['a"b'], files: [] } })).toThrow("unusual name");
  });

  it("refuses a malformed share id", () => {
    expect(() => buildSteps({ ...input, shareIds: ["../x"] })).toThrow("share id");
  });

  it("refuses a privacy deletion that leaves the docroot or hits the gate's files", () => {
    expect(() => buildSteps({ ...input, deleteNow: ["../chronicle-private/config.php"] })).toThrow("rules");
    expect(() => buildSteps({ ...input, deleteNow: [".htaccess"] })).toThrow("gate's own files");
    expect(() => buildSteps({ ...input, deleteNow: ["gate.php"] })).toThrow("gate's own files");
    expect(() => buildSteps({ ...input, deleteNow: ['photo/a"b'] })).toThrow("unsafe");
  });
});

describe("checkSteps: the remote paths of every step", () => {
  const ok = (op: Op): string[] => checkSteps([{ id: "t", title: "t", ops: [op] }], config);
  const mirror = (local: Extract<Op, { op: "mirror" }>["local"], remote: string, del = false): Op => ({ op: "mirror", local, remote, delete: del, ignoreTime: false });

  it("passes the step lists of many different inputs", () => {
    const variants: Partial<DeployInput>[] = [
      {}, { media: false }, { shareIds: [] }, { deleteNow: [] }, { deleteLater: [] }, { mediaPrivate: false },
      { dist: { dirs: [], files: [] } }, { privateFiles: ["config.php", "gate.php"] },
    ];
    for (const variant of variants) expect(checkSteps(buildSteps({ ...input, ...variant }), config)).toEqual([]);
  });

  it("never sends the full build, the private media or a share to the docroot", () => {
    expect(ok(mirror({ kind: "dist-full" }, "public_html"))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-full" }, "public_html/site", true))).not.toEqual([]);
    expect(ok(mirror({ kind: "chronicle-media-private" }, "public_html/media"))).not.toEqual([]);
    expect(ok(mirror({ kind: "chronicle-media-private" }, "public_html/media-private"))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-share", id: A }, `public_html/s/${A}`, true))).not.toEqual([]);
    expect(ok(mirror({ kind: "gate-lib" }, "public_html/gate/lib"))).not.toEqual([]);
    expect(ok({ op: "put", local: { kind: "private-file", name: "users.json" }, remote: "public_html/users.json" })).not.toEqual([]);
    expect(ok({ op: "put", local: { kind: "private-file", name: "config.php" }, remote: "public_html/config.php" })).not.toEqual([]);
    expect(ok({ op: "put", local: { kind: "private-file", name: "shares.json" }, remote: "public_html/shares.json" })).not.toEqual([]);
  });

  it("never sends public files into the private folder", () => {
    expect(ok(mirror({ kind: "dist-dir", name: "photo" }, "chronicle-private/photo"))).not.toEqual([]);
    expect(ok(mirror({ kind: "chronicle-media" }, "chronicle-private/media"))).not.toEqual([]);
    expect(ok({ op: "put", local: { kind: "private-file", name: "gate.php" }, remote: "chronicle-private/gate.php" })).not.toEqual([]);
  });

  it("sends nothing to a place outside the two folders, or with a path that climbs", () => {
    expect(ok(mirror({ kind: "dist-dir", name: "photo" }, "other/photo"))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-dir", name: "photo" }, "public_html/../photo"))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-dir", name: "photo" }, "/public_html/photo"))).not.toEqual([]);
    expect(ok({ op: "mkdir", remote: "public_html2" })).not.toEqual([]);
    expect(ok({ op: "rm", remote: "chronicle-privateX/a", recursive: false })).not.toEqual([]);
  });

  it("never deletes inside media or _astro or at the root of the docroot", () => {
    expect(ok(mirror({ kind: "chronicle-media" }, "public_html/media", true))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-dir", name: "_astro" }, "public_html/_astro", true))).not.toEqual([]);
    expect(ok(mirror({ kind: "chronicle-media-private" }, "chronicle-private/media-private", true))).not.toEqual([]);
    expect(ok(mirror({ kind: "dist-dir", name: "media" }, "public_html/media"))).not.toEqual([]);
    expect(ok({ op: "rm", remote: "public_html", recursive: true })).not.toEqual([]);
    expect(ok({ op: "rm", remote: "public_html/media", recursive: true })).not.toEqual([]);
  });

  it("allows a recursive removal only of a folder directly in shares/", () => {
    expect(ok({ op: "rm", remote: `chronicle-private/shares/${A}`, recursive: true })).toEqual([]);
    expect(ok({ op: "rm", remote: "chronicle-private/shares", recursive: true })).not.toEqual([]);
    expect(ok({ op: "rm", remote: `chronicle-private/shares/${A}/site`, recursive: true })).not.toEqual([]);
    expect(ok({ op: "rm", remote: "chronicle-private/site", recursive: true })).not.toEqual([]);
    expect(ok({ op: "mv", source: "chronicle-private/site", target: "public_html/site" })).not.toEqual([]);
  });

  it("allows only the documented permissions", () => {
    expect(ok({ op: "chmod", mode: "700", remote: "chronicle-private" })).toEqual([]);
    expect(ok({ op: "chmod", mode: "644", remote: "public_html/gate.php" })).toEqual([]);
    expect(ok({ op: "chmod", mode: "777", remote: "chronicle-private" } as unknown as Op)).not.toEqual([]);
    expect(ok({ op: "chmod", mode: "644", remote: "chronicle-private/config.php" })).not.toEqual([]);
    expect(ok({ op: "chmod", mode: "700", remote: "public_html" })).not.toEqual([]);
  });
});

describe("pruneShareOps", () => {
  it("removes the folders of shares that are not live, and their leftovers, and nothing else", () => {
    expect(pruneShareOps(config, [A, `${A}.new`, B, `${B}.new`, "CCCCCCCCCCCCCCCCCCCCCA.new", "notes", ".", "..", `${A}x`], [A])).toEqual([
      { op: "rm", remote: `chronicle-private/shares/${B}`, recursive: true },
      { op: "rm", remote: `chronicle-private/shares/${B}.new`, recursive: true },
      { op: "rm", remote: "chronicle-private/shares/CCCCCCCCCCCCCCCCCCCCCA.new", recursive: true },
    ]);
  });

  it("produces operations that pass the rules", () => {
    const resolved = pruneShareOps(config, [B, `${B}.new`], []);
    expect(checkSteps([{ id: "p", title: "p", ops: resolved }], config)).toEqual([]);
  });
});

describe("buildSteps: leftovers of interrupted uploads", () => {
  it("are swept before the media mirrors, in media/ and media-private/ only", () => {
    const steps = buildSteps(input);
    for (const [id, remote] of [["public-media", "public_html/media"], ["private-media", "chronicle-private/media-private"]] as const) {
      const list = steps.find((step) => step.id === id)?.ops ?? [];
      const sweep = list.findIndex((op) => op.op === "rm-temp" && op.remote === remote);
      expect(sweep).toBeGreaterThan(-1);
      expect(sweep).toBeLessThan(list.findIndex((op) => op.op === "mirror"));
    }
    for (const remote of ["public_html", "public_html/photo", "chronicle-private/site", "public_html/media/2026"]) {
      expect(checkSteps([{ id: "x", title: "x", ops: [{ op: "rm-temp", remote }] }], config)).toHaveLength(1);
    }
  });
});

describe("buildSteps: a waiting file whose record went private", () => {
  const photo = (id: string, visibility: "public" | "private") => ({
    id,
    visibility,
    variants: { avif: [{ width: 1, height: 1, bytes: 1, path: `2026/${id}.w1.bbbbbbbb.avif` }], jpeg: { width: 1, height: 1, bytes: 1, path: `2026/${id}.w1.bbbbbbbb.jpg` } },
  });
  const index = { photos: [photo("still-public", "public"), photo("went-private", "private")] } as unknown as ChronicleIndex;
  const empty = { version: 1 as const, recordedAt: "x", files: {} };

  it("lands in the privacy-deletions step, the one of a public record keeps waiting", () => {
    const queued = mergeLater(emptyLater(), ["media/2026/went-private.w1.aaaaaaaa.avif", "media/2026/still-public.w1.aaaaaaaa.avif", "_astro/old.js"], empty, new Date(0));
    const { now, state } = reclassifyLater(queued, index, empty);
    expect(now).toEqual(["media/2026/went-private.w1.aaaaaaaa.avif"]);
    expect(Object.keys(state.entries).sort()).toEqual(["_astro/old.js", "media/2026/still-public.w1.aaaaaaaa.avif"]);
    const steps = buildSteps({ ...input, deleteNow: now, deleteLater: [] });
    expect(steps[0]?.id).toBe("delete-now");
    expect(steps[0]?.ops).toContainEqual({ op: "rm", remote: "public_html/media/2026/went-private.w1.aaaaaaaa.avif", recursive: false });
    expect(ops(steps.slice(1)).some((op) => op.op === "rm" && op.remote.includes("went-private"))).toBe(false);
  });
});
