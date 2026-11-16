import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listFiles, pruneMedia, writeFileAtomic } from "./fs-utils.ts";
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
