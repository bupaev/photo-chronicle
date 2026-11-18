/**
 * Videos through the whole pipeline, on synthetic clips made by ffmpeg in the test (fictitious metadata,
 * the layout Phase 0 found in real exports) and a synthetic Lightroom catalogue. Skipped without ffmpeg.
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { artifactsOf, mediaDiskPath } from "../src/lib/media-spec.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import type { Photo } from "../src/lib/schema.ts";
import { listFiles } from "./fs-utils.ts";
import { runPipeline } from "./pipeline.ts";
import type { PipelineConfig } from "./pipeline.ts";
import { formatSummary } from "./summary.ts";
import { probeVideo } from "./video-probe.ts";
import { checkVideoTools } from "./video-tools.ts";
import { metadataProblems } from "./video-validate.ts";

const hasFfmpeg =
  spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

const silent = { info: () => undefined, verbose: () => undefined };

function ffmpeg(args: string[]): void {
  const result = spawnSync("ffmpeg", ["-v", "error", "-y", "-nostdin", ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
}

const testSource = (size: string, seconds: number, rate = 30) => ["-f", "lavfi", "-i", `testsrc=d=${seconds}:s=${size}:r=${rate}`];
const tone = (seconds: number) => ["-f", "lavfi", "-i", `sine=d=${seconds}`];
const encodeSource = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];

/** A fictitious clip: a UTC creation time, an ISO 6709 location, a maker and a model, as a phone writes them. */
const personal = (created: string, location?: string) => [
  "-metadata", `creation_time=${created}`,
  ...(location === undefined ? [] : ["-metadata", `location=${location}`]),
  "-metadata", "make=TESTCAM",
];

function makeClips(dir: string): void {
  // Landscape with audio, GPS in the file.
  ffmpeg([...testSource("640x360", 2), ...tone(2), ...encodeSource, "-c:a", "aac", ...personal("2026-01-12T13:34:00Z", "+48.2000+016.3700/"), join(dir, "20260112-clip-a.mp4")]);
  // Portrait without audio, taken in the last minutes of the year in UTC.
  ffmpeg([...testSource("360x640", 2), ...encodeSource, ...personal("2025-12-31T23:30:00Z"), join(dir, "20251231-clip-b.mp4")]);
  // Landscape pixels with a display matrix of 90 degrees: shown as portrait.
  ffmpeg([...testSource("640x360", 2), ...tone(2), ...encodeSource, "-c:a", "aac", ...personal("2026-01-12T13:40:00Z"), join(dir, "rot-source.mp4")]);
  ffmpeg(["-display_rotation", "90", "-i", join(dir, "rot-source.mp4"), "-c", "copy", join(dir, "20260112-clip-c.mp4")]);
  // Half a second, smaller than the cap.
  ffmpeg([...testSource("320x180", 0.5), ...encodeSource, ...personal("2026-01-12T13:45:00Z"), join(dir, "20260112-clip-d.mp4")]);
  // Variable frame rate: a gap in the timestamps.
  ffmpeg([...testSource("320x240", 2), "-vf", "select='not(between(n,10,30))'", "-fps_mode", "vfr", ...encodeSource, ...personal("2026-01-12T13:50:00Z"), join(dir, "20260112-clip-e.mp4")]);
}

type Row = { base: string; time: string; keywords?: number[]; xmp: string };

function xmpOf(parts: { title?: string; caption?: string; keywords?: string[]; paths?: string[]; gps?: [number, number] }): string {
  const bag = (tag: string, items: string[]) => `<${tag}><rdf:Bag>${items.map((item) => `<rdf:li>${item}</rdf:li>`).join("")}</rdf:Bag></${tag}>`;
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:lr="http://ns.adobe.com/lightroom/1.0/" xmlns:exif="http://ns.adobe.com/exif/1.0/"${parts.gps ? ` exif:GPSLatitude="${parts.gps[0]},0.0N" exif:GPSLongitude="${parts.gps[1]},0.0E"` : ""}>${
    parts.title ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${parts.title}</rdf:li></rdf:Alt></dc:title>` : ""
  }${parts.caption ? `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${parts.caption}</rdf:li></rdf:Alt></dc:description>` : ""}${
    parts.keywords ? bag("dc:subject", parts.keywords) : ""
  }${parts.paths ? bag("lr:hierarchicalSubject", parts.paths) : ""}</rdf:Description></rdf:RDF></x:xmpmeta>`;
}

function xmpBlob(xmp: string): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(Buffer.byteLength(xmp));
  return Buffer.concat([head, deflateSync(Buffer.from(xmp))]);
}

/** A tiny Lightroom catalogue. Keywords: 1 root, 2 People (1), 3 Ada Example (2), 4 Private (1), 5 Harbour (1). */
function makeCatalogue(path: string, rows: Row[]): void {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName, extension);
    CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile, captureTime, fileFormat);
    CREATE TABLE Adobe_AdditionalMetadata (id_local INTEGER PRIMARY KEY, image, xmp BLOB);
    CREATE TABLE AgLibraryKeywordImage (id_local INTEGER PRIMARY KEY, image, tag);
    CREATE TABLE AgLibraryKeyword (id_local INTEGER PRIMARY KEY, name, parent);
    CREATE TABLE AgLibraryIPTC (id_local INTEGER PRIMARY KEY, image, caption);
    INSERT INTO AgLibraryKeyword VALUES (1, NULL, NULL), (2, 'People', 1), (3, 'Ada Example', 2), (4, 'Private', 1), (5, 'Harbour', 1);
  `);
  rows.forEach((row, index) => {
    const id = index + 1;
    db.prepare("INSERT INTO AgLibraryFile VALUES (?, ?, 'MP4')").run(id, row.base);
    db.prepare("INSERT INTO Adobe_images VALUES (?, ?, ?, 'VIDEO')").run(id, id, row.time);
    db.prepare("INSERT INTO Adobe_AdditionalMetadata (image, xmp) VALUES (?, ?)").run(id, xmpBlob(row.xmp));
    for (const tag of row.keywords ?? []) db.prepare("INSERT INTO AgLibraryKeywordImage (image, tag) VALUES (?, ?)").run(id, tag);
    db.prepare("INSERT INTO AgLibraryIPTC (image, caption) VALUES (?, NULL)").run(id);
  });
  db.close();
}

const CATALOGUE_ROWS: Row[] = [
  // clip-a: public, described, its GPS only in the file.
  { base: "clip-a", time: "2026-01-12T14:34:00.000", xmp: xmpOf({ title: "Harbour at noon", caption: "Boats.", keywords: ["harbour"], paths: ["Places|Harbour"] }), keywords: [5] },
  // clip-b: the owner typed the keyword Private in Lightroom.
  { base: "clip-b", time: "2026-01-01T00:30:00.000", xmp: xmpOf({ keywords: ["Private"] }), keywords: [4] },
  // clip-c: a person as a keyword (not on the allowlist), GPS edited in Lightroom.
  { base: "clip-c", time: "2026-01-12T14:40:00.000", xmp: xmpOf({ paths: ["People|Ada Example"], gps: [50, 10] }), keywords: [3] },
  // clip-d: described, public. clip-e: not in the catalogue.
  { base: "clip-d", time: "2026-01-12T14:45:00.000", xmp: xmpOf({ title: "Short" }) },
];

const ALBUM_MD = "---\ntitle: Test clips\n---\nSynthetic clips.\n";

describe.skipIf(!hasFfmpeg)(
  "pipeline with videos (needs ffmpeg and ffprobe: brew install ffmpeg)",
  () => {
    let root: string;
    let config: PipelineConfig;
    let catalogueFile: string;
    const outDir = () => join(root, "out");
    const read = async (): Promise<Photo[]> =>
      chronicleIndexSchema.parse(JSON.parse(await readFile(join(outDir(), "index.json"), "utf8"))).photos;
    const byId = (photos: Photo[], id: string): Photo => {
      const found = photos.find((photo) => photo.id === id);
      if (!found) throw new Error(`no record ${id}`);
      return found;
    };
    const renditionPath = (record: Photo): string => {
      const path = artifactsOf(record).find((a) => a.role === "video")?.path;
      if (path === undefined) throw new Error("no rendition");
      return path;
    };
    const mtimeOf = async (record: Photo, role: "video" | "sprite"): Promise<number> => {
      const artifact = artifactsOf(record).find((a) => a.role === role);
      if (!artifact) throw new Error("no such artifact");
      return (await stat(join(outDir(), mediaDiskPath(artifact.path)))).mtimeMs;
    };

    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), "chronicle-video-"));
      const album = join(root, "content", "20260112 - Test clips");
      await mkdir(album, { recursive: true });
      makeClips(album);
      await rm(join(album, "rot-source.mp4"));
      await writeFile(join(album, "album.md"), ALBUM_MD);
      // A photo of the folder: its offset is what a clip without a catalogue entry takes.
      await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 90, g: 120, b: 80 } } }).jpeg().toFile(join(album, "20260112-photo.jpg"));
      const exiftool = new ExifTool();
      try {
        await exiftool.write(join(album, "20260112-photo.jpg"), { DateTimeOriginal: "2026:01:12 14:51:00", OffsetTimeOriginal: "+01:00" }, { writeArgs: ["-overwrite_original"] });
      } finally {
        await exiftool.end();
      }
      // A Live Photo: the still and its companion clip. The clip is not a video of the gallery.
      await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 10, g: 20, b: 30 } } }).jpeg().toFile(join(album, "20260112-live.jpg"));
      await writeFile(join(album, "20260112-live.mov"), "not a video at all");

      const catalogues = join(root, "catalogues");
      await mkdir(join(catalogues, "cat2026"), { recursive: true });
      catalogueFile = join(catalogues, "cat2026", "cat2026.lrcat");
      makeCatalogue(catalogueFile, CATALOGUE_ROWS);
      config = {
        contentDir: join(root, "content"),
        outDir: outDir(),
        force: false,
        concurrency: 2,
        verbose: false,
        lightroomCatalogs: catalogues,
      };
    }, 120_000);

    afterAll(async () => {
      await rm(root, { recursive: true, force: true });
    });

    // The tests below run in order and build on each other's output, like the runs of a real library.
    it("encodes the clips, writes records and files, and strips the metadata", async () => {
      const first = await runPipeline(config, silent).catch((error: unknown) => {
        throw new Error(`${String(error)}: ${(error as { details?: string[] }).details?.join(" | ")}`);
      });
      console.log(`video encode time on synthetic clips: ${(first.videos.encodeMs / 1000).toFixed(1)} s for ${first.videos.encoded} clips`);
      expect(first.videos).toMatchObject({ total: 5, encoded: 5, reused: 0 });
      expect(first.processed).toBe(2); // the two stills; the Live Photo's clip is skipped

      const photos = await read();
      expect(photos.filter((p) => p.kind === "video")).toHaveLength(5);

      const a = byId(photos, "20260112-clip-a");
      if (a.kind !== "video") throw new Error("expected a video");
      expect(a).toMatchObject({
        title: "Harbour at noon",
        description: "Boats.",
        tags: ["harbour", "Harbour"].filter((tag) => a.tags.includes(tag)),
        visibility: "public",
        takenAt: "2026-01-12T14:34:00",
        utcOffset: "+01:00",
        width: 640,
        height: 360,
      });
      // The file's own GPS is used when the catalogue has none.
      expect(a.gps?.lat).toBeCloseTo(48.2, 3);
      expect(a.video).toMatchObject({ hasAudio: true });
      expect(a.video.duration).toBeGreaterThan(1.5);
      expect(a.video.sprite).toMatchObject({ columns: 3, rows: 3, frames: 9, cellWidth: 480, cellHeight: 270 });
      expect(a.video.sprite.times).toHaveLength(9);
      const hash8 = /\.video\.([0-9a-f]{8})\.mp4$/.exec(a.video.sources[0]?.path ?? "")?.[1];
      expect(hash8).toBeDefined();
      expect(artifactsOf(a).every((artifact) => artifact.path.includes(`.${hash8}.`))).toBe(true);

      // The clip that is private in Lightroom, the one with a person, and the one not in the catalogue.
      expect(byId(photos, "20251231-clip-b")).toMatchObject({ visibility: "private", visibilityReasons: ["keyword"], utcOffset: "+01:00", takenAt: "2026-01-01T00:30:00" });
      const c = byId(photos, "20260112-clip-c");
      expect(c).toMatchObject({ visibility: "private", width: 360, height: 640 });
      expect(c.visibilityReasons.some((reason) => reason.startsWith("person:"))).toBe(true);
      expect(c.gps).toMatchObject({ lat: 50, lon: 10 });
      const e = byId(photos, "20260112-clip-e");
      expect(e).toMatchObject({ visibility: "private", visibilityReasons: ["needs-review"], utcOffset: "+01:00" });
      expect(first.videos.needsReview).toEqual(["20260112 - Test clips/20260112-clip-e.mp4"]);
      expect(first.warnings.some((warning) => warning.includes("20260112-clip-e.mp4: is not in any Lightroom catalogue"))).toBe(true);
      expect(formatSummary(first)).toContain("videos to review (1)");

      // The renditions are constant frame rate, with sound only where the source had it.
      const e2 = await probeVideo(join(outDir(), mediaDiskPath(renditionPath(e))));
      expect(e2.variableFrameRate).toBe(false);
      expect(e2.rFrameRate).toEqual({ num: 30, den: 1 });
      expect(e2).toMatchObject({ hasAudio: false, rotation: 0 });
      const b = byId(photos, "20251231-clip-b");
      if (b.kind !== "video") throw new Error("expected a video");
      expect(b.video.hasAudio).toBe(false);
      expect(b).toMatchObject({ width: 360, height: 640 });
      expect(await probeVideo(join(outDir(), mediaDiskPath(renditionPath(a))))).toMatchObject({ hasAudio: true });
      // A short clip is not upscaled, and its sprite times lie inside it.
      const d = byId(photos, "20260112-clip-d");
      if (d.kind !== "video") throw new Error("expected a video");
      expect(d).toMatchObject({ width: 320, height: 180 });
      expect(Math.max(...d.video.sprite.times)).toBeLessThanOrEqual(d.video.duration);

      // Public clips are in media/, private ones in media-private/, nothing else is left behind.
      const onDisk = new Set([
        ...(await listFiles(join(outDir(), "media"))).map((file) => `media/${file}`),
        ...(await listFiles(join(outDir(), "media-private"))).map((file) => `media-private/${file}`),
      ]);
      const expected = new Set(photos.flatMap((photo) => artifactsOf(photo).map((artifact) => mediaDiskPath(artifact.path))));
      expect(onDisk).toEqual(expected);
      expect((await listFiles(join(outDir(), ".video-tmp"))).length).toBe(0);

      // Every rendition is clean: no GPS, no non-zero dates, no XMP, no personal groups.
      const exiftool = new ExifTool();
      try {
        for (const photo of photos) {
          if (photo.kind !== "video") continue;
          for (const source of photo.video.sources) {
            const tags = await exiftool.readRaw(join(outDir(), mediaDiskPath(source.path)), ["-a", "-G1"]);
            expect(metadataProblems({ ...tags })).toEqual([]);
            expect(Object.keys(tags).some((key) => /GPS|XMP|Keys|UserData/.test(key))).toBe(false);
            const bytes = await readFile(join(outDir(), mediaDiskPath(source.path)));
            expect(bytes.includes(Buffer.from("TESTCAM"))).toBe(false);
          }
        }
      } finally {
        await exiftool.end();
      }
    }, 240_000);

    it("reuses everything on a second run", async () => {
      const before = await read();
      const second = await runPipeline(config, silent);
      expect(second.videos).toMatchObject({ total: 5, encoded: 0, reused: 5, encodeMs: 0 });
      expect(await read()).toEqual(before);
    }, 120_000);

    it("refreshes only the metadata when the catalogue changes", async () => {
      const before = await read();
      const clipA = byId(before, "20260112-clip-a");
      const renditionTime = await mtimeOf(clipA, "video");
      await utimes(catalogueFile, new Date(), new Date());
      const db = new DatabaseSync(catalogueFile);
      db.prepare("UPDATE Adobe_AdditionalMetadata SET xmp = ? WHERE image = 1").run(
        xmpBlob(xmpOf({ title: "Harbour at dusk", keywords: ["harbour", "Private"] })),
      );
      db.close();
      const refreshed = await runPipeline(config, silent);
      expect(refreshed.videos).toMatchObject({ encoded: 0, refreshed: 1, reused: 4 });
      const after = byId(await read(), "20260112-clip-a");
      expect(after).toMatchObject({ title: "Harbour at dusk", visibility: "private" });
      // It moved to the private root with its poster and sprite, and was not encoded again.
      expect(artifactsOf(after).every((artifact) => artifact.root === "private")).toBe(true);
      expect(await mtimeOf(after, "video")).toBe(renditionTime);
    }, 120_000);

    it("repairs a missing sprite and a cut-short poster from the rendition", async () => {
      const before = byId(await read(), "20260112-clip-a");
      const sprite = artifactsOf(before).find((a) => a.role === "sprite");
      const jpeg = artifactsOf(before).find((a) => a.role === "jpeg");
      if (!sprite || !jpeg) throw new Error("expected artifacts");
      await rm(join(outDir(), mediaDiskPath(sprite.path)));
      await writeFile(join(outDir(), mediaDiskPath(jpeg.path)), "cut");
      const renditionTime = await mtimeOf(before, "video");
      const repaired = await runPipeline(config, silent);
      expect(repaired.videos).toMatchObject({ encoded: 0, repaired: 1 });
      const after = byId(await read(), "20260112-clip-a");
      expect((await stat(join(outDir(), mediaDiskPath(sprite.path)))).size).toBeGreaterThan(1000);
      expect((await stat(join(outDir(), mediaDiskPath(jpeg.path)))).size).toBe(after.variants.jpeg.bytes);
      expect(await mtimeOf(after, "video")).toBe(renditionTime);
    }, 120_000);

    it("uses the cached catalogue values, with a warning, when the catalogue is not configured", async () => {
      const without: PipelineConfig = { ...config };
      delete without.lightroomCatalogs;
      const run = await runPipeline(without, silent);
      expect(run.videos.encoded).toBe(0);
      const photos = await read();
      expect(byId(photos, "20260112-clip-a")).toMatchObject({ title: "Harbour at dusk", visibility: "private" });
      expect(run.warnings.some((warning) => warning.includes("20260112-clip-a.mp4") && warning.includes("CHRONICLE_LIGHTROOM_CATALOGS is not set"))).toBe(true);
      // The clip the catalogue never knew stays held back.
      expect(byId(photos, "20260112-clip-e").visibilityReasons).toEqual(["needs-review"]);
    }, 120_000);

    it("encodes again when the source changes, and prunes the old files", async () => {
      const before = byId(await read(), "20260112-clip-d");
      const source = join(root, "content", "20260112 - Test clips", "20260112-clip-d.mp4");
      ffmpeg([...testSource("320x180", 0.6), ...encodeSource, ...personal("2026-01-12T13:45:00Z"), source]);
      const run = await runPipeline(config, silent);
      expect(run.videos.encoded).toBe(1);
      const after = byId(await read(), "20260112-clip-d");
      expect(after.sourceHash).not.toBe(before.sourceHash);
      const files = (await listFiles(join(outDir(), "media"))).join("\n");
      for (const artifact of artifactsOf(before)) expect(files.includes(artifact.path)).toBe(false);
    }, 120_000);
  },
);

describe.skipIf(!hasFfmpeg)("pipeline with an HDR clip (needs ffmpeg)", () => {
  it("converts it with zscale, or fails that clip saying how to fix it", async () => {
    const root = await mkdtemp(join(tmpdir(), "chronicle-hdr-"));
    try {
      const album = join(root, "content", "20260112 - Test clips");
      await mkdir(album, { recursive: true });
      await writeFile(join(album, "album.md"), ALBUM_MD);
      ffmpeg([
        ...testSource("320x180", 1), ...encodeSource,
        "-vf", "setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc",
        "-color_primaries", "bt2020", "-color_trc", "smpte2084", "-colorspace", "bt2020nc",
        ...personal("2026-01-12T13:34:00Z"), join(album, "20260112-hdr.mp4"),
      ]);
      expect((await probeVideo(join(album, "20260112-hdr.mp4"))).colorTransfer).toBe("smpte2084");
      const config: PipelineConfig = { contentDir: join(root, "content"), outDir: join(root, "out"), force: false, concurrency: 1, verbose: false };
      if ((await checkVideoTools()).hdr) {
        expect((await runPipeline(config, silent)).videos.encoded).toBe(1);
        return;
      }
      await expect(runPipeline(config, silent)).rejects.toMatchObject({ details: [expect.stringContaining("brew install ffmpeg-full")] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});
