import { access, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PipelineError, defaultDeps, runPipeline } from "./pipeline.ts";
import type { PipelineConfig, PipelineDeps } from "./pipeline.ts";

/**
 * What a run reads and encodes when nothing, a timestamp, or the content of a source changed, and
 * what a photo that failed leaves behind in the cache. The collaborators are counted, not mocked:
 * the real files are processed. Every test starts from its own content root and output folder
 * and brings the state it needs itself (a first run, a changed file); none relies on another.
 */

const silent = { info: () => undefined, verbose: () => undefined };

async function createJpeg(path: string, shade: number): Promise<void> {
  await sharp({
    create: { width: 96, height: 64, channels: 3, background: { r: shade, g: 90, b: 60 } },
  })
    .jpeg()
    .toFile(path);
}

describe("pipeline incrementality", () => {
  let root: string;
  let config: PipelineConfig;
  let hashed: string[];
  let encoded: number;
  const a = () => join(root, "content", "20260101-A.jpg");
  const b = () => join(root, "content", "20260102-B.jpg");
  const cachePath = () => join(root, "out", "cache.json");

  const deps: PipelineDeps = {
    ...defaultDeps,
    hashSource: (file, settings) => {
      hashed.push(file);
      return defaultDeps.hashSource(file, settings);
    },
    encodeVariant: (file, plan, settings) => {
      encoded += 1;
      return defaultDeps.encodeVariant(file, plan, settings);
    },
  };

  async function run(overrides: Partial<PipelineConfig> = {}) {
    hashed = [];
    encoded = 0;
    return runPipeline({ ...config, ...overrides }, silent, deps);
  }

  async function exists(path: string): Promise<boolean> {
    return access(path).then(
      () => true,
      () => false,
    );
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "chronicle-incremental-"));
    await mkdir(join(root, "content"), { recursive: true });
    await createJpeg(a(), 100);
    await createJpeg(b(), 160);
    config = {
      contentDir: join(root, "content"),
      outDir: join(root, "out"),
      force: false,
      concurrency: 2,
      verbose: false,
    };
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("hashes and encodes everything on the first run and records size and mtime", async () => {
    const first = await run();
    expect(first.processed).toBe(2);
    expect(hashed).toHaveLength(2);
    const cache = JSON.parse(await readFile(cachePath(), "utf8")) as {
      entries: Record<string, { sourceSize?: number; sourceMtimeMs?: number }>;
    };
    for (const entry of Object.values(cache.entries)) {
      expect(entry.sourceSize).toBeGreaterThan(0);
      expect(entry.sourceMtimeMs).toBeGreaterThan(0);
    }
  });

  it("does not read an unchanged source", async () => {
    await run();
    const second = await run();
    expect(second.reused).toBe(2);
    expect(second.processed).toBe(0);
    expect(hashed).toEqual([]);
    expect(encoded).toBe(0);
  });

  it("rehashes a touched file but does not re-encode it, then trusts it again", async () => {
    await run();
    const later = new Date(Date.now() + 3_600_000);
    await utimes(a(), later, later);
    const touched = await run();
    expect(hashed).toEqual([a()]);
    expect(touched.processed).toBe(0);
    expect(touched.reused).toBe(2);
    expect(encoded).toBe(0);

    await run();
    expect(hashed).toEqual([]);
  });

  it("re-encodes a file whose content changed", async () => {
    await run();
    await createJpeg(a(), 30);
    const changed = await run();
    expect(hashed).toEqual([a()]);
    expect(changed.processed).toBe(1);
    expect(changed.reused).toBe(1);
    expect(encoded).toBeGreaterThan(0);
  });

  it("hashes once, without re-encoding, when the cache comes from before the fast path", async () => {
    await run();
    const cache = JSON.parse(await readFile(cachePath(), "utf8")) as {
      entries: Record<string, Record<string, unknown>>;
    };
    for (const entry of Object.values(cache.entries)) {
      delete entry["sourceSize"];
      delete entry["sourceMtimeMs"];
    }
    await writeFile(cachePath(), JSON.stringify(cache));

    const upgraded = await run();
    expect(hashed).toHaveLength(2);
    expect(upgraded.processed).toBe(0);
    expect(upgraded.reused).toBe(2);
    expect(encoded).toBe(0);

    await run();
    expect(hashed).toEqual([]);
  });

  it("--force ignores the fast path", async () => {
    await run();
    const forced = await run({ force: true });
    expect(hashed).toHaveLength(2);
    expect(forced.processed).toBe(2);
  });

  it("re-encodes a photo whose media file is missing, reading its source for the new name", async () => {
    const before = await run();
    const photo = before.index.photos.find((p) => p.id === "20260101-a");
    expect(photo).toBeDefined();
    if (!photo) return;
    await rm(join(config.outDir, "media", photo.variants.jpeg.path));

    const repaired = await run();
    expect(repaired.processed).toBe(1);
    expect(hashed).toEqual([a()]);
    expect(await exists(join(config.outDir, "media", photo.variants.jpeg.path))).toBe(true);
  });

  it("keeps the cache of the photos that worked when another one fails, and does not trust the failed one", async () => {
    const good = await run();
    const bBefore = good.index.photos.find((p) => p.id === "20260102-b");
    expect(bBefore).toBeDefined();

    // Unreadable content with a new size and mtime: the cached entry of b is stale now.
    await writeFile(b(), "not a jpeg");
    await expect(run()).rejects.toThrow(PipelineError);
    const cache = JSON.parse(await readFile(cachePath(), "utf8")) as {
      entries: Record<string, unknown>;
    };
    expect(Object.keys(cache.entries)).toEqual(["20260101-a"]);

    // Same file, same size and mtime as the failed run: it must fail again, not be reused.
    const again = await run().catch((error: unknown) => error);
    expect(again).toBeInstanceOf(PipelineError);
    expect(again instanceof PipelineError && again.details.join()).toContain("20260102-B.jpg");
    expect(hashed).toEqual([b()]);

    // Fixed: only b is processed, a comes from the cache the failed runs kept.
    await createJpeg(b(), 200);
    const fixed = await run();
    expect(fixed.processed).toBe(1);
    expect(fixed.reused).toBe(1);
    expect(hashed).toEqual([b()]);
  });
});
