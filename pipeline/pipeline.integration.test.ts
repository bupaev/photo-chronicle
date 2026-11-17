import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { listFiles } from "./fs-utils.ts";
import { PipelineError, runPipeline } from "./pipeline.ts";
import type { PipelineConfig } from "./pipeline.ts";

const BERLIN_MD = "---\ntitle: Rain in Lisbon\nplace: Berlin\n---\nA **grey** day.\n";
const RUSSIAN_MD =
  "---\ntitle: Зимний день\ntype: story\nsubtitle: Snow\n---\nIntro\n\n![[20260918-B.jpg | 40%]] [[]]\n> Snow falls.\n\n![[missing.jpg]]\n";

const silent = { info: () => undefined, verbose: () => undefined };

async function createJpeg(
  path: string,
  width: number,
  height: number,
  orientation?: number,
) {
  const image = sharp({
    create: { width, height, channels: 3, background: { r: 120, g: 160, b: 90 } },
  });
  await image
    .jpeg()
    .withMetadata(orientation ? { orientation } : {})
    .toFile(path);
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

/**
 * The pipeline over a small real content root (JPEGs with EXIF, two collections, a loose photo).
 * Every test gets a fresh root and output folder and runs the pipeline itself where it needs a
 * first run; none depends on what another test did.
 */
describe("pipeline (integration)", () => {
  let root: string;
  let config: PipelineConfig;
  const contentDir = () => join(root, "content");
  const outDir = () => join(root, "out");

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "chronicle-test-"));
    const berlin = join(contentDir(), "20260910 - Rain in Lisbon");
    const russian = join(contentDir(), "2026-09-18 Зимний день");
    await mkdir(berlin, { recursive: true });
    await mkdir(russian, { recursive: true });

    await createJpeg(join(berlin, "20260910-A.jpg"), 640, 480);
    await createJpeg(join(russian, "20260918-B.jpg"), 640, 480, 6);
    await createJpeg(join(contentDir(), "20260101-C.JPG"), 300, 200);
    await writeFile(join(contentDir(), "notes.txt"), "not a photo");
    await writeFile(join(berlin, "album.md"), BERLIN_MD);
    await writeFile(join(russian, "story.md"), RUSSIAN_MD);

    const exiftool = new ExifTool();
    try {
      await exiftool.write(
        join(berlin, "20260910-A.jpg"),
        {
          DateTimeOriginal: "2026:09:10 14:31:53",
          OffsetTimeOriginal: "+01:00",
          GPSLatitude: 52.5208,
          GPSLatitudeRef: "N",
          GPSLongitude: 13.409,
          GPSLongitudeRef: "E",
          Make: "TESTCAM",
          Model: "T-1",
          Title: "Grey street",
          Subject: ["berlin", "street", "berlin"],
        },
        { writeArgs: ["-overwrite_original"] },
      );
    } finally {
      await exiftool.end();
    }

    config = {
      contentDir: contentDir(),
      outDir: outDir(),
      force: false,
      concurrency: 2,
      verbose: false,
    };
  }, 60_000);

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("builds a valid index with variants that carry no metadata", async () => {
    const first = await runPipeline(config, silent);
    expect(first.processed).toBe(3);
    expect(first.reused).toBe(0);

    const index = chronicleIndexSchema.parse(
      JSON.parse(await readFile(join(outDir(), "index.json"), "utf8")),
    );
    expect(index.photos.map((p) => p.id)).toEqual([
      "20260918-b",
      "20260910-a",
      "20260101-c",
    ]);
    expect(index.albums.map((a) => a.id)).toEqual(["rain-in-lisbon-2026-09-10"]);
    expect(index.albums[0]).toMatchObject({
      type: "event",
      place: "Berlin",
      descriptionHtml: "<p>A <strong>grey</strong> day.</p>",
    });
    expect(index.stories.map((story) => story.id)).toEqual(["zimniy-den-2026-09-18"]);
    expect(index.stories[0]?.blocks.map((block) => block.kind)).toEqual([
      "prose",
      "layout",
    ]);
    expect(first.warnings.some((w) => w.includes('"missing.jpg"'))).toBe(true);

    const a = index.photos.find((p) => p.id === "20260910-a");
    expect(a).toMatchObject({
      takenAt: "2026-09-10T14:31:53",
      utcOffset: "+01:00",
      title: "Grey street",
      tags: ["berlin", "street"],
      camera: { make: "TESTCAM", model: "T-1" },
      albumId: "rain-in-lisbon-2026-09-10",
    });
    expect(a?.gps?.lat).toBeCloseTo(52.5208, 3);

    // Orientation 6 swaps the stored 640x480 into a 480x640 portrait.
    const b = index.photos.find((p) => p.id === "20260918-b");
    expect([b?.width, b?.height]).toEqual([480, 640]);
    expect(b?.variants.avif.at(-1)).toMatchObject({ width: 480, height: 640 });

    const c = index.photos.find((p) => p.id === "20260101-c");
    expect(c?.takenAt).toBe("2026-01-01T00:00:00");
    expect(c?.albumId).toBeNull();
    expect(index.photos.find((p) => p.id === "20260918-b")).toMatchObject({
      albumId: null,
      storyId: "zimniy-den-2026-09-18",
    });
    expect(first.warnings.some((w) => w.includes("20260101-C.JPG"))).toBe(true);
    expect(first.warnings.some((w) => w.includes("notes.txt"))).toBe(true);

    const exiftool = new ExifTool();
    try {
      for (const photo of index.photos) {
        for (const variant of [...photo.variants.avif, photo.variants.jpeg]) {
          const file = join(outDir(), "media", variant.path);
          expect(await exists(file)).toBe(true);
          const meta = await sharp(file).metadata();
          expect(meta.exif).toBeUndefined();
          expect(meta.xmp).toBeUndefined();
          expect(meta.icc).toBeUndefined();
          const tags = await exiftool.read(file);
          expect(tags.GPSLatitude).toBeUndefined();
          expect(tags.Make).toBeUndefined();
          expect(tags.Title).toBeUndefined();
          expect(tags.DateTimeOriginal).toBeUndefined();
        }
      }
    } finally {
      await exiftool.end();
    }
  }, 120_000);

  it("reuses everything from the cache on the second run", async () => {
    const first = await runPipeline(config, silent);
    const second = await runPipeline(config, silent);
    expect(second.processed).toBe(0);
    expect(second.reused).toBe(3);
    expect(second.index).toEqual(first.index);
    expect(second.warnings).toEqual(first.warnings);
  }, 60_000);

  it("applies markdown edits without re-encoding any image", async () => {
    const first = await runPipeline(config, silent);
    const berlin = join(contentDir(), "20260910 - Rain in Lisbon");
    await writeFile(
      join(berlin, "album.md"),
      "---\ntitle: Berlin Grey\ntype: place\n---\n",
    );
    const renamed = await runPipeline(config, silent);
    expect(renamed.processed).toBe(0);
    expect(renamed.refreshed).toBe(0);
    expect(renamed.index.albums.map((a) => [a.id, a.type])).toEqual([
      ["berlin-grey-2026-09-10", "place"],
    ]);
    expect(renamed.index.photos.find((p) => p.id === "20260910-a")?.albumId).toBe(
      "berlin-grey-2026-09-10",
    );

    await rm(join(berlin, "album.md"));
    const unpublished = await runPipeline(config, silent);
    expect(unpublished.processed).toBe(0);
    expect(unpublished.index.albums).toEqual([]);
    expect(
      unpublished.index.photos.find((p) => p.id === "20260910-a")?.albumId,
    ).toBeNull();

    await writeFile(join(berlin, "album.md"), BERLIN_MD);
    const restored = await runPipeline(config, silent);
    expect(restored.processed).toBe(0);
    expect(restored.index).toEqual(first.index);
  }, 60_000);

  it("--force reprocesses without changing the output", async () => {
    const first = await runPipeline(config, silent);
    const forced = await runPipeline({ ...config, force: true }, silent);
    expect(forced.processed).toBe(3);
    expect(forced.index).toEqual(first.index);
  }, 120_000);

  it("removes variants when a source disappears", async () => {
    const first = await runPipeline(config, silent);
    const victim = first.index.photos.find((p) => p.id === "20260101-c");
    expect(victim).toBeDefined();
    if (!victim) return;
    await rm(join(contentDir(), "20260101-C.JPG"));

    const third = await runPipeline(config, silent);
    expect(third.removed).toBe(1);
    expect(third.index.photos).toHaveLength(2);
    for (const variant of [...victim.variants.avif, victim.variants.jpeg]) {
      expect(await exists(join(outDir(), "media", variant.path))).toBe(false);
    }
    const remaining = await listFiles(join(outDir(), "media"));
    expect(remaining.every((file) => file.startsWith("2026/"))).toBe(true);
    expect(await exists(join(outDir(), "media", "2026"))).toBe(true);
  }, 60_000);

  it("fails hard on invalid front matter and writes nothing new", async () => {
    const berlin = join(contentDir(), "20260910 - Rain in Lisbon");
    await runPipeline(config, silent);
    await writeFile(join(berlin, "album.md"), "no front matter here");
    const before = await readFile(join(outDir(), "index.json"), "utf8");
    await expect(runPipeline(config, silent)).rejects.toThrow(/Invalid album markdown/);
    expect(await readFile(join(outDir(), "index.json"), "utf8")).toBe(before);
  }, 60_000);

  it("fails hard on duplicate ids and writes nothing new", async () => {
    await runPipeline(config, silent);
    await createJpeg(join(contentDir(), "20260910-a.jpg"), 100, 100);
    const before = await readFile(join(outDir(), "index.json"), "utf8");
    await expect(runPipeline(config, silent)).rejects.toThrow(PipelineError);
    expect(await readFile(join(outDir(), "index.json"), "utf8")).toBe(before);
  }, 60_000);
});

describe("pipeline (photos outside album folders)", () => {
  it("includes a photo from a folder with an invalid album name, without an album", async () => {
    const root = await mkdtemp(join(tmpdir(), "chronicle-misc-"));
    try {
      const content = join(root, "content");
      await mkdir(join(content, "misc"), { recursive: true });
      await createJpeg(join(content, "misc", "20260301-a.jpg"), 320, 240);
      const result = await runPipeline(
        {
          contentDir: content,
          outDir: join(root, "out"),
          force: false,
          concurrency: 1,
          verbose: false,
        },
        silent,
      );
      expect(result.processed).toBe(1);
      expect(result.warnings.some((warning) => warning.includes("without an album"))).toBe(true);
      const index = chronicleIndexSchema.parse(
        JSON.parse(await readFile(join(root, "out", "index.json"), "utf8")),
      );
      expect(index.photos.map((photo) => [photo.id, photo.albumId])).toEqual([
        ["20260301-a", null],
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});
