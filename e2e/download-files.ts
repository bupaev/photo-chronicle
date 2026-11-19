import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "../src/lib/download/crc32.ts";
import { downloadSource } from "../src/lib/download/source.ts";
import { mediaDiskPath } from "../src/lib/media-spec.ts";
import { chronicleIndexSchema } from "../src/lib/schema.ts";
import { E2E_ENV } from "./env.ts";

/**
 * The download of a fixture record as the pipeline made it (the pipeline output is the source of the file
 * name, which carries a content hash): the URL path, the exact bytes on disk and the kind. Read when a
 * spec starts, after `e2e/prepare.ts` has run. Any record, private ones included: whether a visitor may
 * have it is what the specs test.
 */
type DownloadOnDisk = {
  url: string;
  path: string;
  bytes: Buffer;
  extension: "jpg" | "mp4";
  kind: "photo" | "video";
};

const index = chronicleIndexSchema.parse(JSON.parse(readFileSync(join(E2E_ENV.CHRONICLE_OUT_DIR, "index.json"), "utf8")));

export function downloadOnDisk(id: string): DownloadOnDisk {
  const record = index.photos.find((photo) => photo.id === id);
  if (record === undefined) throw new Error(`the e2e index has no record ${id}`);
  const source = downloadSource(record);
  return {
    url: `/media/${source.path}`,
    path: source.path,
    bytes: readFileSync(join(E2E_ENV.CHRONICLE_OUT_DIR, mediaDiskPath(source.path))),
    extension: source.extension,
    kind: source.kind,
  };
}

/** The size as the page writes it: `16 KB`, `1.3 MB` (decimal units). */
export function sizeLabel(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

type ZipFile = { name: string; data: Buffer };

/**
 * The files of a ZIP archive in the order of its central directory, each checked against its CRC and
 * size (STORED entries only, no ZIP64: the archives of these specs are small).
 */
export function readZip(zip: Buffer): ZipFile[] {
  const end = zip.length - 22;
  if (zip.readUInt32LE(end) !== 0x06054b50) throw new Error("not a ZIP archive (no end record)");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files: ZipFile[] = [];
  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("broken central directory");
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    if (method !== 0) throw new Error(`${name}: expected a STORED entry`);
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(from, from + size);
    if (crc32(data) !== crc) throw new Error(`${name}: CRC mismatch`);
    files.push({ name, data });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}
