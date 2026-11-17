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
import { mkdir, readdir, readFile, rename, rm, writeFile, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { folders, photos } from "./content.ts";
import type { FixturePhoto } from "./content.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const TARGET = join(HERE, "..", ".content");
const HASH_FILE = join(TARGET, ".fixture-hash");

/** Hash of everything the generated content depends on. */
async function sourceHash(): Promise<string> {
  const hash = createHash("sha256");
  const markdown = (await readdir(join(HERE, "markdown"))).sort();
  const files = [join(HERE, "build-content.ts"), join(HERE, "content.ts")].concat(
    markdown.map((name) => join(HERE, "markdown", name)),
  );
  for (const file of files) hash.update(file.slice(HERE.length)).update(await readFile(file));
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
  if (photo.gps) {
    const { lat, lon } = photo.gps;
    args.push(
      `-GPSLatitude=${Math.abs(lat)}`,
      `-GPSLatitudeRef=${lat >= 0 ? "N" : "S"}`,
      `-GPSLongitude=${Math.abs(lon)}`,
      `-GPSLongitudeRef=${lon >= 0 ? "E" : "W"}`,
    );
  }
  if (photo.city) args.push(`-XMP-photoshop:City=${photo.city}`);
  if (photo.country) args.push(`-XMP-photoshop:Country=${photo.country}`);
  return args;
}

async function generate(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  for (const folder of Object.values(folders)) {
    await mkdir(join(directory, folder.dirName), { recursive: true });
    if (folder.markdown) {
      await copyFile(join(HERE, "markdown", folder.markdown), join(directory, folder.dirName, "album.md"));
    }
  }
  const exiftool = new ExifTool({ maxProcs: 4 });
  try {
    await Promise.all(
      photos.map(async (photo) => {
        const path = join(folderPath(directory, photo), photo.file);
        await sharp(Buffer.from(artwork(photo))).jpeg({ quality: 85 }).toFile(path);
        await exiftool.write(path, {}, { writeArgs: exifArgs(photo) });
      }),
    );
  } finally {
    await exiftool.end();
  }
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
      ? `Generated ${photos.length} photos in ${((Date.now() - started) / 1000).toFixed(1)} s: ${TARGET}`
      : `Synthetic content is current: ${TARGET}`,
  );
}
