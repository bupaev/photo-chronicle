import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isDownloadPath } from "../src/lib/media-spec.ts";
import { defaultDeps, runPipeline } from "./pipeline.ts";
import type { PipelineConfig, PipelineDeps } from "./pipeline.ts";
import { ENCODING_SETTINGS } from "./photo-variants.ts";
import { formatSummary } from "./summary.ts";

/**
 * The download of a photo (`<id>.full.<hash8>.jpg`): what is in it, what is not, and how the cache treats it.
 * The source is a synthetic JPEG whose tags carry a fictitious credit AND everything that must not survive
 * (a place, a camera, keywords, a title, a caption, a person).
 */

const silent = { info: () => undefined, verbose: () => undefined };

const exists = (path: string) => access(path).then(() => true, () => false);

/** Tags that may be in a download: the capture time, the credit, and the structural tags of an EXIF block. */
const ALLOWED = new Set([
  "IFD0:Artist",
  "IFD0:Copyright",
  "ExifIFD:DateTimeOriginal",
  "ExifIFD:OffsetTimeOriginal",
  "IFD0:YCbCrPositioning",
  "ExifIFD:ExifVersion",
  "ExifIFD:ComponentsConfiguration",
  "ExifIFD:ColorSpace",
  "ExifIFD:ExifImageWidth",
  "ExifIFD:ExifImageHeight",
]);

/** Every tag ExifTool finds in a file, `Group:Tag`, without its own bookkeeping, the file system and the computed groups (Composite, MWG). */
async function tagsOf(exiftool: ExifTool, file: string): Promise<Record<string, unknown>> {
  const record = await exiftool.readRaw(file, ["-G1", "-s", "-a", "-ee"]);
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => !/^(?:ExifTool|System|File|Composite|MWG|SourceFile)\b/.test(key) && key.includes(":")),
  );
}

describe("a photo's download", () => {
  let root: string;
  let config: PipelineConfig;
  let counts: { hashed: number; variants: number; downloads: number };
  let settings = ENCODING_SETTINGS;
  const dir = () => join(root, "content", "20260910 - Rain in Lisbon");
  const source = () => join(dir(), "20260910-A.jpg");
  const outDir = () => join(root, "out");
  const cachePath = () => join(outDir(), "cache.json");

  const deps = (): PipelineDeps => ({
    ...defaultDeps,
    settings,
    hashSource: (file, text) => {
      counts.hashed += 1;
      return defaultDeps.hashSource(file, text);
    },
    encodeVariant: (file, plan, encoding) => {
      counts.variants += 1;
      return defaultDeps.encodeVariant(file, plan, encoding);
    },
    encodeDownload: (file, metadata, encoding) => {
      counts.downloads += 1;
      return defaultDeps.encodeDownload(file, metadata, encoding);
    },
  });

  async function run(overrides: Partial<PipelineConfig> = {}) {
    counts = { hashed: 0, variants: 0, downloads: 0 };
    return runPipeline({ ...config, ...overrides }, silent, deps());
  }

  async function readCache() {
    return JSON.parse(await readFile(cachePath(), "utf8")) as { entries: Record<string, { photo: Record<string, unknown> }> };
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "chronicle-download-"));
    settings = ENCODING_SETTINGS;
    await mkdir(dir(), { recursive: true });
    // Stored 640x480, orientation 6: the download is a 480x640 portrait.
    await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 120, g: 160, b: 90 } } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(source());
    await writeFile(join(dir(), "album.md"), "---\ntitle: Rain in Lisbon\n---\nA grey day.\n");
    const exiftool = new ExifTool();
    try {
      await exiftool.write(
        source(),
        {
          DateTimeOriginal: "2026:09:10 14:31:53",
          OffsetTimeOriginal: "+01:00",
          Artist: "Ada Fictitious",
          Copyright: "(c) 2026 Ada Fictitious",
          GPSLatitude: 52.5208,
          GPSLatitudeRef: "N",
          GPSLongitude: 13.409,
          GPSLongitudeRef: "E",
          Make: "TESTCAM",
          Model: "T-1",
          LensModel: "TEST 35mm",
          SerialNumber: "SN-123456",
          Title: "Grey street",
          Description: "A caption that names Boris Imaginary",
          Subject: ["berlin", "street"],
          Keywords: ["iptc-keyword"],
          Creator: "Ada Fictitious",
          "Sub-location": "Nowhere Square",
        },
        { writeArgs: ["-overwrite_original"] },
      );
    } finally {
      await exiftool.end();
    }
    config = { contentDir: join(root, "content"), outDir: outDir(), force: false, concurrency: 2, verbose: false };
  }, 60_000);

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("is a full-size, orientation-applied JPEG recorded in the index with its real size", async () => {
    const result = await run();
    const photo = result.index.photos[0];
    if (photo?.kind !== "photo") throw new Error("expected a photo");
    expect(photo.download.path).toMatch(/^2026\/20260910-a\.full\.[0-9a-f]{8}\.jpg$/);
    expect(isDownloadPath(photo.download.path)).toBe(true);
    // The source's own size: no resize (480x640 after orientation), and not one of the variants' hashes.
    expect([photo.download.width, photo.download.height]).toEqual([480, 640]);
    const file = join(outDir(), "media", photo.download.path);
    expect((await stat(file)).size).toBe(photo.download.bytes);
    const meta = await sharp(file).metadata();
    expect([meta.format, meta.width, meta.height, meta.space, meta.isProgressive]).toEqual(["jpeg", 480, 640, "srgb", true]);
    expect(photo.download.path.split(".").at(-2)).not.toBe(photo.variants.jpeg.path.split(".").at(-2));
    expect(formatSummary(result)).toMatch(/downloads:\s+1 files, /);
  }, 120_000);

  it("carries the capture time and the credit of the source and nothing else", async () => {
    const result = await run();
    const photo = result.index.photos[0];
    if (photo?.kind !== "photo") throw new Error("expected a photo");
    const exiftool = new ExifTool();
    try {
      const tags = await tagsOf(exiftool, join(outDir(), "media", photo.download.path));
      expect(tags["ExifIFD:DateTimeOriginal"]).toBe("2026:09:10 14:31:53");
      expect(tags["ExifIFD:OffsetTimeOriginal"]).toBe("+01:00");
      expect(tags["IFD0:Artist"]).toBe("Ada Fictitious");
      expect(tags["IFD0:Copyright"]).toBe("(c) 2026 Ada Fictitious");
      // Orientation is applied to the pixels, so there is no Orientation tag to apply twice.
      expect(tags["IFD0:Orientation"]).toBeUndefined();
      expect([tags["ExifIFD:ExifImageWidth"], tags["ExifIFD:ExifImageHeight"]]).toEqual([480, 640]);
      const unexpected = Object.keys(tags).filter((key) => !ALLOWED.has(key));
      expect(unexpected).toEqual([]);
    } finally {
      await exiftool.end();
    }
    const raw = await readFile(join(outDir(), "media", photo.download.path), "latin1");
    for (const text of ["Boris", "Imaginary", "TESTCAM", "SN-123456", "Nowhere", "iptc-keyword", "Grey street", "berlin"]) {
      expect(raw.includes(text), text).toBe(false);
    }
  }, 120_000);

  it("leaves Artist and Copyright out when the source has none, and the offset when it is unknown", async () => {
    const exiftool = new ExifTool();
    try {
      await exiftool.write(source(), {}, { writeArgs: ["-overwrite_original", "-Artist=", "-Copyright=", "-Creator=", "-OffsetTimeOriginal=", "-OffsetTime=", "-OffsetTimeDigitized="] });
      const result = await run();
      const photo = result.index.photos[0];
      if (photo?.kind !== "photo") throw new Error("expected a photo");
      const tags = await tagsOf(exiftool, join(outDir(), "media", photo.download.path));
      expect(Object.keys(tags).filter((key) => /Artist|Copyright|Offset/.test(key))).toEqual([]);
      expect(tags["ExifIFD:DateTimeOriginal"]).toBe("2026:09:10 14:31:53");
    } finally {
      await exiftool.end();
    }
  }, 120_000);

  it("is made again, alone, for a cached photo that has none (a cache from before downloads)", async () => {
    const first = await run();
    const before = first.index.photos[0];
    if (before?.kind !== "photo") throw new Error("expected a photo");
    const cache = await readCache();
    for (const entry of Object.values(cache.entries)) delete entry.photo["download"];
    await writeFile(cachePath(), JSON.stringify(cache));

    const second = await run();
    expect(second.repaired).toBe(1);
    expect(second.processed).toBe(0);
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 1 });
    expect(second.index).toEqual(first.index);
    expect(formatSummary(second)).toContain("1 download made");

    const third = await run();
    expect(third.reused).toBe(1);
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 0 });
  }, 120_000);

  it("is made again, alone, when its file is gone or damaged", async () => {
    const first = await run();
    const photo = first.index.photos[0];
    if (photo?.kind !== "photo") throw new Error("expected a photo");
    const file = join(outDir(), "media", photo.download.path);
    await rm(file);
    const second = await run();
    expect(second.repaired).toBe(1);
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 1 });
    expect((await stat(file)).size).toBe(photo.download.bytes);

    await writeFile(file, "cut short");
    const third = await run();
    expect(third.repaired).toBe(1);
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 1 });
    expect((await stat(file)).size).toBe(photo.download.bytes);
  }, 120_000);

  it("reuses everything on a second run", async () => {
    const first = await run();
    const second = await run();
    expect(second.reused).toBe(1);
    expect(second.repaired).toBe(0);
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 0 });
    expect(second.index).toEqual(first.index);
  }, 120_000);

  it("gets a new name and is the only file made again when its quality changes", async () => {
    const first = await run();
    const before = first.index.photos[0];
    if (before?.kind !== "photo") throw new Error("expected a photo");

    settings = { ...ENCODING_SETTINGS, download: { ...ENCODING_SETTINGS.download, quality: 60 } };
    const second = await run();
    const after = second.index.photos[0];
    if (after?.kind !== "photo") throw new Error("expected a photo");
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 1 });
    expect(after.download.path).not.toBe(before.download.path);
    expect(after.download.bytes).toBeLessThan(before.download.bytes);
    // Nothing else was renamed: the variants keep their names.
    expect(after.variants).toEqual(before.variants);
    // The old download is pruned, the new one is there.
    expect(await exists(join(outDir(), "media", before.download.path))).toBe(false);
    expect(await exists(join(outDir(), "media", after.download.path))).toBe(true);
  }, 120_000);

  it("keeps its name when only the variant settings change", async () => {
    const first = await run();
    const before = first.index.photos[0];
    if (before?.kind !== "photo") throw new Error("expected a photo");
    // A different AVIF quality re-encodes the variants (new hash8) but the download is unaffected.
    settings = { ...ENCODING_SETTINGS, avif: { ...ENCODING_SETTINGS.avif, qualityBySize: { ...ENCODING_SETTINGS.avif.qualityBySize, 400: 49 } } };
    const second = await run();
    const after = second.index.photos[0];
    if (after?.kind !== "photo") throw new Error("expected a photo");
    expect(after.variants.jpeg.path).not.toBe(before.variants.jpeg.path);
    expect(after.download.path).toBe(before.download.path);
  }, 120_000);

  it("is renamed, not re-encoded, when a photo's folder becomes private, and lives in the private root", async () => {
    const first = await run();
    const before = first.index.photos[0];
    if (before?.kind !== "photo") throw new Error("expected a photo");
    await writeFile(join(dir(), "album.md"), "---\ntitle: Rain in Lisbon\nvisibility: private\n---\nA grey day.\n");
    const second = await run();
    const after = second.index.photos[0];
    if (after?.kind !== "photo") throw new Error("expected a photo");
    expect(counts).toEqual({ hashed: 0, variants: 0, downloads: 0 });
    expect(after.download.path).toBe(`private/${before.download.path}`);
    expect(await exists(join(outDir(), "media-private", before.download.path))).toBe(true);
    expect(await exists(join(outDir(), "media", before.download.path))).toBe(false);
  }, 120_000);
});
