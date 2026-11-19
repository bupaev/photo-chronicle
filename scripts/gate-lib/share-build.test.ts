import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sharePath } from "../../src/lib/shares.ts";
import type { ShareRecord } from "../../src/lib/shares.ts";
import { buildShare, indexFingerprint, removeShareBuild, staleShareBuild } from "./share-build.ts";

const ID = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";
const NOW = Math.floor(Date.now() / 1000);
const record: ShareRecord = { id: ID, kind: "album", target: "a-1", path: sharePath("album", "a-1"), created: NOW, expires: NOW + 1000 };

const variant = (name: string) => ({ width: 10, height: 10, bytes: 1, path: `private/2026/${name}` });
const index = {
  version: 4,
  accessPolicy: 2,
  photos: [
    {
      kind: "photo", id: "p1", file: "p1.jpg", albumId: "a-1", width: 10, height: 10, aspectRatio: 1, takenAt: "2026-01-01T10:00:00", utcOffset: null,
      tags: [], people: [], visibility: "private", visibilityReasons: ["album:a-1"], thumbhash: "AAAA", sourceHash: "0".repeat(64),
      variants: { avif: [variant("p1.w10.abcd1234.avif")], jpeg: variant("p1.w10.abcd1234.jpg") },
      download: variant("p1.full.abcd1234.jpg"),
    },
  ],
  albums: [{ id: "a-1", dirName: "a", title: "A", date: "2026-01-01", photoIds: ["p1"], coverId: "p1", visibility: "private", type: "event" }],
  stories: [],
  people: [],
};

/** A project with a valid index and a fake `pnpm` that builds (or fails) the way the test says. */
function project(fake: string): { cwd: string; places: { sharesFile: string; distRoot: string }; env: NodeJS.ProcessEnv } {
  const cwd = mkdtempSync(join(tmpdir(), "chronicle-share-build-"));
  mkdirSync(join(cwd, "out"));
  writeFileSync(join(cwd, "out", "index.json"), JSON.stringify(index));
  mkdirSync(join(cwd, "bin"));
  writeFileSync(join(cwd, "bin", "pnpm"), `#!/bin/sh\n${fake}\n`);
  chmodSync(join(cwd, "bin", "pnpm"), 0o755);
  return {
    cwd,
    places: { sharesFile: join(cwd, "shares.json"), distRoot: join(cwd, "dist-shares") },
    env: { PATH: `${join(cwd, "bin")}:${process.env["PATH"] ?? ""}`, CHRONICLE_OUT_DIR: join(cwd, "out") },
  };
}

describe("buildShare", () => {
  it("builds into a staging folder, swaps it in, writes media.json beside the site, and leaves nothing else", async () => {
    const { cwd, places, env } = project('mkdir -p "$CHRONICLE_DIST_DIR" && echo NEW > "$CHRONICLE_DIST_DIR/index.html"');
    const report = await buildShare(record, places, env, cwd);
    expect(report.privatePhotos).toBe(1);
    expect(readdirSync(places.distRoot)).toEqual([ID]);
    expect(readFileSync(join(places.distRoot, ID, "site", "index.html"), "utf8")).toBe("NEW\n");
    expect(JSON.parse(readFileSync(join(places.distRoot, ID, "media.json"), "utf8")).files).toEqual(["2026/p1.full.abcd1234.jpg", "2026/p1.w10.abcd1234.avif", "2026/p1.w10.abcd1234.jpg"]);
    // A second build replaces the folder as a whole: a page of the old build is gone.
    writeFileSync(join(places.distRoot, ID, "site", "old-page.html"), "OLD");
    await buildShare(record, places, env, cwd);
    expect(existsSync(join(places.distRoot, ID, "site", "old-page.html"))).toBe(false);
    expect(readdirSync(places.distRoot)).toEqual([ID]);
  });

  it("leaves the current build untouched when the new one fails, and never prints the id", async () => {
    const ok = project('mkdir -p "$CHRONICLE_DIST_DIR" && echo GOOD > "$CHRONICLE_DIST_DIR/index.html"');
    await buildShare(record, ok.places, ok.env, ok.cwd);
    // The same folders, a build that fails halfway and says the folder it was building.
    const failing = project('mkdir -p "$CHRONICLE_DIST_DIR" && echo HALF > "$CHRONICLE_DIST_DIR/index.html"; echo "boom in $CHRONICLE_DIST_DIR" >&2; exit 1');
    mkdirSync(join(failing.places.distRoot, ID, "site"), { recursive: true });
    writeFileSync(join(failing.places.distRoot, ID, "site", "index.html"), "CURRENT");
    const error = await buildShare(record, failing.places, failing.env, failing.cwd).catch((e: unknown) => String(e));
    expect(error).toMatch(/build failed/);
    expect(error).toContain("boom");
    expect(error).not.toContain(ID);
    expect(readFileSync(join(failing.places.distRoot, ID, "site", "index.html"), "utf8")).toBe("CURRENT");
    expect(readdirSync(failing.places.distRoot)).toEqual([ID]);
  });

  it("removes the build, the staging folder and the old one", async () => {
    const { cwd, places, env } = project('mkdir -p "$CHRONICLE_DIST_DIR" && echo x > "$CHRONICLE_DIST_DIR/index.html"');
    await buildShare(record, places, env, cwd);
    mkdirSync(join(places.distRoot, `${ID}.staging`));
    await removeShareBuild(places.distRoot, ID);
    expect(readdirSync(places.distRoot)).toEqual([]);
  });
});

describe("share build freshness", () => {
  const hash = indexFingerprint("index text");
  it("accepts a build made from the same index and refuses any other", () => {
    expect(staleShareBuild(JSON.stringify({ version: 1, indexHash: hash, files: [] }), hash)).toBeNull();
    expect(staleShareBuild(JSON.stringify({ version: 1, indexHash: indexFingerprint("older"), files: [] }), hash)).toMatch(/another state/);
    expect(staleShareBuild(JSON.stringify({ version: 1, files: [] }), hash)).toMatch(/another state/);
    expect(staleShareBuild(null, hash)).toMatch(/no media.json/);
    expect(staleShareBuild("{nope", hash)).toMatch(/cannot be read/);
  });

  it("writes the hash of the index into media.json, and a revoke hint when the target is gone", async () => {
    const { cwd, places, env } = project(`mkdir -p "$CHRONICLE_DIST_DIR"`);
    await buildShare(record, places, env, cwd);
    const written = JSON.parse(readFileSync(join(places.distRoot, ID, "media.json"), "utf8"));
    expect(written.indexHash).toBe(indexFingerprint(readFileSync(join(cwd, "out", "index.json"), "utf8")));
    await expect(buildShare({ ...record, target: "gone", path: sharePath("album", "gone") }, places, env, cwd)).rejects.toThrow("pnpm share revoke");
  });
});
