/**
 * Generates the synthetic content root of the end-to-end tests (`e2e/.content/`, gitignored) from
 * the description in `content.ts`: flat-colour JPEGs with their number drawn in, EXIF and XMP
 * written with ExifTool, album and story markdown copied from `markdown/`. Reproducible (no
 * randomness besides the seeded generator in `content.ts`) and cached: the directory is rebuilt
 * only when this script, the description or the markdown changed.
 *
 *     node e2e/fixtures/build-content.ts [--force]
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { mkdir, readdir, readFile, rename, rm, writeFile, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { ALLOWED_PEOPLE, PEOPLE, allPhotos, folders } from "./content.ts";
import type { FixturePhoto } from "./content.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const TARGET = join(HERE, "..", ".content");
const HASH_FILE = join(TARGET, ".fixture-hash");
/** The synthetic Lightroom catalogue of the clips (`CHRONICLE_LIGHTROOM_CATALOGS` in `e2e/env.ts`), next to the content root. */
export const CATALOGUES_DIR = join(HERE, "..", ".catalogs");

/** The first line of `ffmpeg -version`: part of the stamp, since a new ffmpeg renames the renditions. */
function ffmpegVersion(): string {
  const result = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error("ffmpeg and ffprobe are needed to generate the e2e clips (brew install ffmpeg; CI installs it).");
  return result.stdout.split("\n")[0] ?? "";
}

/** Hash of everything the generated content depends on. */
async function sourceHash(): Promise<string> {
  const hash = createHash("sha256");
  const markdown = (await readdir(join(HERE, "markdown"))).sort();
  const files = [join(HERE, "build-content.ts"), join(HERE, "content.ts")].concat(
    markdown.map((name) => join(HERE, "markdown", name)),
  );
  for (const file of files) hash.update(file.slice(HERE.length)).update(await readFile(file));
  hash.update(ffmpegVersion());
  return hash.digest("hex");
}

/** Seven-segment digits as rectangles: no fonts, so the same pixels everywhere. */
const SEGMENTS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abged",
  "3": "abgcd",
  "4": "fgbc",
  "5": "afgcd",
  "6": "afgedc",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
};

function digit(char: string, x: number, y: number, unit: number): string {
  const t = unit;
  const w = unit * 6;
  const h = unit * 5;
  const rects: Record<string, [number, number, number, number]> = {
    a: [x, y, w, t],
    b: [x + w - t, y, t, h],
    c: [x + w - t, y + h, t, h],
    d: [x, y + 2 * h - t, w, t],
    e: [x, y + h, t, h],
    f: [x, y, t, h],
    g: [x, y + h - t / 2, w, t],
  };
  return [...(SEGMENTS[char] ?? "")]
    .map((segment) => {
      const rect = rects[segment];
      return rect ? `<rect x="${rect[0]}" y="${rect[1]}" width="${rect[2]}" height="${rect[3]}"/>` : "";
    })
    .join("");
}

function artwork(photo: FixturePhoto): string {
  const { width, height, n } = photo;
  const hue = (n * 37) % 360;
  const unit = Math.max(2, Math.round(Math.min(width, height) / 40));
  const text = String(n).padStart(3, "0");
  const total = text.length * unit * 8;
  const start = Math.round((width - total) / 2);
  const top = Math.round(height / 2 - unit * 5);
  const digits = [...text].map((char, index) => digit(char, start + index * unit * 8, top, unit)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${hue},60%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},60%,28%)"/>
</linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<g fill="#fff" stroke="#000" stroke-width="${Math.max(1, unit / 4)}">${digits}</g></svg>`;
}

function folderPath(root: string, photo: FixturePhoto): string {
  return photo.folder === null ? root : join(root, folders[photo.folder].dirName);
}

function exifArgs(photo: FixturePhoto): string[] {
  const [date = "", time = ""] = photo.takenAt.split("T");
  const args = [
    "-overwrite_original",
    "-codedcharacterset=utf8",
    `-DateTimeOriginal=${date.replaceAll("-", ":")} ${time}`,
    "-OffsetTimeOriginal=+01:00",
    `-Make=${photo.camera.make}`,
    `-Model=${photo.camera.model}`,
    `-LensModel=${photo.camera.lens}`,
    "-FNumber=2.8",
    "-ExposureTime=1/250",
    "-ISO=200",
    "-FocalLength=35",
  ];
  if (photo.title) args.push(`-XMP-dc:Title=${photo.title}`);
  if (photo.description) args.push(`-XMP-dc:Description=${photo.description}`);
  for (const tag of photo.tags) args.push(`-XMP-dc:Subject+=${tag}`, `-IPTC:Keywords+=${tag}`);
  if (photo.coverTag) args.push(`-XMP-dc:Subject+=${photo.coverTag} ${photo.coverTag}`);
  if (photo.gps) {
    const { lat, lon } = photo.gps;
    args.push(
      `-GPSLatitude=${Math.abs(lat)}`,
      `-GPSLatitudeRef=${lat >= 0 ? "N" : "S"}`,
      `-GPSLongitude=${Math.abs(lon)}`,
      `-GPSLongitudeRef=${lon >= 0 ? "E" : "W"}`,
    );
  }
  // People as Lightroom writes them: PersonInImage, a named face region and a keyword each.
  const people = photo.people ?? [];
  for (const name of people) {
    args.push(`-XMP-iptcExt:PersonInImage+=${name}`, `-XMP-dc:Subject+=${name}`, `-IPTC:Keywords+=${name}`);
  }
  if (photo.privateKeyword) args.push("-XMP-dc:Subject+=private", "-IPTC:Keywords+=private");
  if (people.length > 0 || photo.unnamedFace) {
    const regions = [
      ...people.map((name, index) => `{Area={X=${0.3 + index * 0.3},Y=0.4,W=0.1,H=0.15,Unit=normalized},Name=${name},Type=Face}`),
      ...(photo.unnamedFace ? ["{Area={X=0.5,Y=0.5,W=0.12,H=0.2,Unit=normalized},Type=Face}"] : []),
    ];
    args.push(
      `-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=${photo.width},H=${photo.height},Unit=pixel},RegionList=[${regions.join(",")}]}`,
    );
  }
  if (photo.city) args.push(`-XMP-photoshop:City=${photo.city}`);
  if (photo.country) args.push(`-XMP-photoshop:Country=${photo.country}`);
  return args;
}

/** A 640x360 clip of two seconds with a tone, a UTC creation time and nothing else personal. */
function makeClip(path: string, photo: FixturePhoto): void {
  const result = spawnSync(
    "ffmpeg",
    [
      "-v", "error", "-y", "-nostdin",
      "-f", "lavfi", "-i", `testsrc=d=${photo.video?.seconds ?? 2}:s=${photo.width}x${photo.height}:r=30`,
      "-f", "lavfi", "-i", `sine=d=${photo.video?.seconds ?? 2}`,
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
      "-metadata", `creation_time=${photo.video?.fileTakenAtUtc ?? ""}`,
      path,
    ],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed for ${photo.file}: ${result.stderr}`);
}

/** Lightroom's XMP of a video, zlib-compressed behind a length, as the catalogue stores it. */
function xmpBlob(photo: FixturePhoto): Buffer {
  const bag = (tag: string, items: string[]) => `<${tag}><rdf:Bag>${items.map((item) => `<rdf:li>${item}</rdf:li>`).join("")}</rdf:Bag></${tag}>`;
  const keywords = [...photo.tags, ...(photo.privateKeyword ? ["Private"] : [])];
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${photo.title ?? ""}</rdf:li></rdf:Alt></dc:title>${bag("dc:subject", keywords)}</rdf:Description></rdf:RDF></x:xmpmeta>`;
  const head = Buffer.alloc(4);
  head.writeUInt32BE(Buffer.byteLength(xmp));
  return Buffer.concat([head, deflateSync(Buffer.from(xmp))]);
}

/** A tiny Lightroom catalogue of the clips, in the tables the pipeline reads. Keywords: 1 root, 4 Private (1), 5 clip (1). */
function makeCatalogue(path: string, clips: readonly FixturePhoto[]): void {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName, extension);
    CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile, captureTime, fileFormat);
    CREATE TABLE Adobe_AdditionalMetadata (id_local INTEGER PRIMARY KEY, image, xmp BLOB);
    CREATE TABLE AgLibraryKeywordImage (id_local INTEGER PRIMARY KEY, image, tag);
    CREATE TABLE AgLibraryKeyword (id_local INTEGER PRIMARY KEY, name, parent);
    CREATE TABLE AgLibraryIPTC (id_local INTEGER PRIMARY KEY, image, caption);
    INSERT INTO AgLibraryKeyword VALUES (1, NULL, NULL), (4, 'Private', 1), (5, 'clip', 1);
  `);
  clips.forEach((photo, index) => {
    const id = index + 1;
    // The catalogue names a video by its file name without the date prefix and the extension.
    db.prepare("INSERT INTO AgLibraryFile VALUES (?, ?, 'MP4')").run(id, photo.file.replace(/^\d{8}-/, "").replace(/\.mp4$/, ""));
    db.prepare("INSERT INTO Adobe_images VALUES (?, ?, ?, 'VIDEO')").run(id, id, `${photo.takenAt}.000`);
    db.prepare("INSERT INTO Adobe_AdditionalMetadata (image, xmp) VALUES (?, ?)").run(id, xmpBlob(photo));
    db.prepare("INSERT INTO AgLibraryKeywordImage (image, tag) VALUES (?, ?)").run(id, 5);
    if (photo.privateKeyword) db.prepare("INSERT INTO AgLibraryKeywordImage (image, tag) VALUES (?, ?)").run(id, 4);
    db.prepare("INSERT INTO AgLibraryIPTC (image, caption) VALUES (?, NULL)").run(id);
  });
  db.close();
}

async function generate(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  for (const folder of Object.values(folders)) {
    await mkdir(join(directory, folder.dirName), { recursive: true });
    if (folder.markdown) {
      await copyFile(join(HERE, "markdown", folder.markdown), join(directory, folder.dirName, "album.md"));
    }
  }
  // The people registry: one person on the allowlist, one listed without it, one not listed at all.
  await writeFile(
    join(directory, "people.yaml"),
    [
      `- name: ${PEOPLE.ada}`,
      `  public: ${ALLOWED_PEOPLE.includes(PEOPLE.ada)}`,
      `- name: ${PEOPLE.boris}`,
      "  id: boris",
      "  public: false",
      "",
    ].join("\n"),
  );
  const exiftool = new ExifTool({ maxProcs: 4 });
  try {
    await Promise.all(
      allPhotos.map(async (photo) => {
        const path = join(folderPath(directory, photo), photo.file);
        if (photo.video) return makeClip(path, photo);
        await sharp(Buffer.from(artwork(photo))).jpeg({ quality: 85 }).toFile(path);
        await exiftool.write(path, {}, { writeArgs: exifArgs(photo) });
      }),
    );
  } finally {
    await exiftool.end();
  }
  // The clips' descriptive fields: Lightroom writes none into a video, so the pipeline reads them from a catalogue.
  await rm(CATALOGUES_DIR, { recursive: true, force: true });
  await mkdir(join(CATALOGUES_DIR, "cat2024"), { recursive: true });
  makeCatalogue(join(CATALOGUES_DIR, "cat2024", "cat2024.lrcat"), allPhotos.filter((photo) => photo.video !== undefined));
}

/** Builds the content unless it is current; returns whether it was rebuilt. */
export async function ensureContent(force = false): Promise<boolean> {
  const hash = await sourceHash();
  const current = await readFile(HASH_FILE, "utf8").catch(() => "");
  if (!force && current.trim() === hash) return false;
  const temp = `${TARGET}.tmp`;
  await rm(temp, { recursive: true, force: true });
  await generate(temp);
  await writeFile(join(temp, ".fixture-hash"), `${hash}\n`);
  await rm(TARGET, { recursive: true, force: true });
  await rename(temp, TARGET);
  return true;
}

export const CONTENT_DIR = TARGET;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const started = Date.now();
  const rebuilt = await ensureContent(process.argv.includes("--force"));
  console.log(
    rebuilt
      ? `Generated ${allPhotos.length} photos in ${((Date.now() - started) / 1000).toFixed(1)} s: ${TARGET}`
      : `Synthetic content is current: ${TARGET}`,
  );
}
