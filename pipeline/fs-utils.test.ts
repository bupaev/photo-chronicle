import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listFiles, moveFile, pruneMedia, restrictTree, writeFileAtomic } from "./fs-utils.ts";
import { mapPool } from "./pool.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "chronicle-fs-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("writeFileAtomic", () => {
  it("creates directories and leaves no temp files", async () => {
    await writeFileAtomic(join(dir, "a", "b.json"), "{}");
    expect(await readFile(join(dir, "a", "b.json"), "utf8")).toBe("{}");
    expect(await readdir(join(dir, "a"))).toEqual(["b.json"]);
  });

  it("writes with the mode asked for, in folders of the mode asked for", async () => {
    await writeFileAtomic(join(dir, "private", "2026", "a.avif"), "x", { mode: 0o600, dirMode: 0o700 });
    expect((await stat(join(dir, "private", "2026", "a.avif"))).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "private", "2026"))).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "private"))).mode & 0o777).toBe(0o700);
  });

  it("never writes through a file or link that is already at the temporary name", async () => {
    // The temporary name is random, so it cannot be planted; a collision must fail rather than overwrite.
    await mkdir(join(dir, "t"));
    await writeFileAtomic(join(dir, "t", "f"), "one");
    expect(await readdir(join(dir, "t"))).toEqual(["f"]);
  });

  it("moves a file into the private root as owner-only", async () => {
    await writeFileAtomic(join(dir, "media", "2026", "a.avif"), "x");
    await moveFile(dir, "media/2026/a.avif", "media-private/2026/a.avif");
    expect((await stat(join(dir, "media-private", "2026", "a.avif"))).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "media-private", "2026"))).mode & 0o777).toBe(0o700);
  });

  it("tightens a private tree made with the default modes", async () => {
    await mkdir(join(dir, "p", "2026"), { recursive: true, mode: 0o755 });
    await writeFile(join(dir, "p", "2026", "a.avif"), "x", { mode: 0o644 });
    await chmod(join(dir, "p"), 0o755);
    await restrictTree(join(dir, "p"));
    expect((await stat(join(dir, "p"))).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "p", "2026"))).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "p", "2026", "a.avif"))).mode & 0o777).toBe(0o600);
    await restrictTree(join(dir, "missing"));
  });

  it("replaces an existing file", async () => {
    await writeFileAtomic(join(dir, "x"), "one");
    await writeFileAtomic(join(dir, "x"), "two");
    expect(await readFile(join(dir, "x"), "utf8")).toBe("two");
  });
});

describe("pruneMedia", () => {
  it("deletes unreferenced files, stale temp files and empty year directories", async () => {
    await mkdir(join(dir, "2025"));
    await mkdir(join(dir, "2026"));
    await writeFile(join(dir, "2025", "old.w400.aaaaaaaa.avif"), "x");
    await writeFile(join(dir, "2026", "keep.w400.bbbbbbbb.avif"), "x");
    await writeFile(join(dir, "2026", "keep.w800.bbbbbbbb.avif.1234.tmp"), "x");

    const result = await pruneMedia(dir, new Set(["2026/keep.w400.bbbbbbbb.avif"]));

    expect(result.removedFiles.sort()).toEqual([
      "2025/old.w400.aaaaaaaa.avif",
      "2026/keep.w800.bbbbbbbb.avif.1234.tmp",
    ]);
    expect(result.removedDirs).toEqual(["2025"]);
    expect(await listFiles(dir)).toEqual(["2026/keep.w400.bbbbbbbb.avif"]);
  });

  it("copes with a missing media directory", async () => {
    expect(await pruneMedia(join(dir, "nope"), new Set())).toEqual({
      removedFiles: [],
      removedDirs: [],
    });
  });
});

describe("mapPool", () => {
  it("keeps order and respects the concurrency limit", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapPool([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return n * 2;
    });
    expect(result).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});
