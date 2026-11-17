import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { listFiles } from "./fs-utils.ts";
import { defaultDeps, runPipeline } from "./pipeline.ts";
import type { PipelineConfig, PipelineDeps } from "./pipeline.ts";
import type { RawExif } from "./photo-metadata.ts";

/**
 * A metadata-only refresh keeps the encoded files but may replace the capture time. The site
 * derives a photo's media folder from the year of its capture time, so a refresh that crosses a
 * year must move the files (a rename, no re-encoding) and the index must name the new paths.
 */

const silent = { info: () => undefined, verbose: () => undefined };

describe("metadata refresh that changes the capture year", () => {
  let root: string;
  let config: PipelineConfig;
  let encoded: number;

  const deps = (capture: string | undefined): PipelineDeps => ({
    ...defaultDeps,
    encodeVariant: (file, plan, settings) => {
      encoded += 1;
      return defaultDeps.encodeVariant(file, plan, settings);
    },
    createExifReader: () => ({
      read: async (): Promise<RawExif> =>
        capture === undefined ? {} : { dateTimeOriginal: capture },
      close: async () => undefined,
    }),
  });

  const exists = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );

  async function indexedPaths(): Promise<{ takenAt: string; paths: string[] }> {
    const index = chronicleIndexSchema.parse(
      JSON.parse(await readFile(join(root, "out", "index.json"), "utf8")),
    );
    const photo = index.photos[0];
    if (!photo) throw new Error("no photo");
    return {
      takenAt: photo.takenAt,
      paths: [...photo.variants.avif.map((variant) => variant.path), photo.variants.jpeg.path],
    };
  }

  /** Makes the next run refresh the metadata: the cached mapping version is out of date. */
  async function outdateMapping(): Promise<void> {
    const path = join(root, "out", "cache.json");
    const cache = JSON.parse(await readFile(path, "utf8")) as {
      entries: Record<string, { mappingVersion: number }>;
    };
    for (const entry of Object.values(cache.entries)) entry.mappingVersion = 0;
    await writeFile(path, JSON.stringify(cache));
  }

  beforeEach(async () => {
    encoded = 0;
    root = await mkdtemp(join(tmpdir(), "chronicle-refresh-"));
    await mkdir(join(root, "content"), { recursive: true });
    await sharp({
      create: { width: 96, height: 64, channels: 3, background: { r: 90, g: 90, b: 60 } },
    })
      .jpeg()
      .toFile(join(root, "content", "20261231-a.jpg"));
    config = {
      contentDir: join(root, "content"),
      outDir: join(root, "out"),
      force: false,
      concurrency: 1,
      verbose: false,
    };
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("moves the media to the new year without re-encoding", async () => {
    const first = await runPipeline(config, silent, deps("2026:12:31 23:30:00"));
    expect(first.processed).toBe(1);
    const before = await indexedPaths();
    expect(before.paths.every((path) => path.startsWith("2026/"))).toBe(true);
    const encodedBefore = encoded;

    await outdateMapping();
    const second = await runPipeline(config, silent, deps("2027:01:01 00:30:00"));
    expect(second.refreshed).toBe(1);
    expect(second.processed).toBe(0);
    expect(encoded).toBe(encodedBefore);

    const after = await indexedPaths();
    expect(after.takenAt).toBe("2027-01-01T00:30:00");
    expect(after.paths).toEqual(before.paths.map((path) => path.replace("2026/", "2027/")));
    for (const path of after.paths) {
      expect(await exists(join(root, "out", "media", path)), path).toBe(true);
    }
    // Nothing is left behind under the old year.
    const files = await listFiles(join(root, "out", "media"));
    expect(files.filter((file) => file.startsWith("2026/"))).toEqual([]);

    // And the next run is quiet.
    const third = await runPipeline(config, silent, deps("2027:01:01 00:30:00"));
    expect(third.processed).toBe(0);
    expect(third.refreshed).toBe(0);
    expect(encoded).toBe(encodedBefore);
  });

  it("leaves the files where they are when the year does not change", async () => {
    await runPipeline(config, silent, deps("2026:12:31 23:30:00"));
    const before = await indexedPaths();
    await outdateMapping();
    const second = await runPipeline(config, silent, deps("2026:06:01 10:00:00"));
    expect(second.refreshed).toBe(1);
    expect((await indexedPaths()).paths).toEqual(before.paths);
  });

  it("is a rule of the index: a path outside the capture year folder does not validate", async () => {
    await runPipeline(config, silent, deps("2026:12:31 23:30:00"));
    const raw: unknown = JSON.parse(await readFile(join(root, "out", "index.json"), "utf8"));
    expect(chronicleIndexSchema.safeParse(raw).success).toBe(true);
    const moved = chronicleIndexSchema.parse(raw);
    const photo = moved.photos[0];
    if (!photo) throw new Error("no photo");
    expect(
      chronicleIndexSchema.safeParse({
        ...moved,
        photos: [{ ...photo, takenAt: "2027-01-01T00:30:00" }],
      }).success,
    ).toBe(false);
  });
});
