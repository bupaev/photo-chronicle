import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeDownload, exifText } from "./photo-encode.ts";

describe("exifText", () => {
  it("trims, drops control characters, caps the length and returns nothing for an empty value", () => {
    expect(exifText("  Ada\u0000Fictitious\n")).toBe("Ada Fictitious");
    expect(exifText("   ")).toBeUndefined();
    expect(exifText(undefined)).toBeUndefined();
    expect(exifText("x".repeat(400))).toHaveLength(255);
  });
});

describe("encodeDownload", () => {
  let dir: string;
  let exiftool: ExifTool;
  const source = () => join(dir, "source.jpg");

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "chronicle-encode-download-"));
    exiftool = new ExifTool();
    await sharp({ create: { width: 90, height: 60, channels: 3, background: { r: 10, g: 100, b: 200 } } })
      .jpeg()
      .withMetadata({ orientation: 8 })
      .toFile(source());
    await exiftool.write(source(), { GPSLatitude: 1, GPSLatitudeRef: "N", GPSLongitude: 2, GPSLongitudeRef: "E", Make: "TESTCAM", Artist: "Someone Else" }, { writeArgs: ["-overwrite_original"] });
  });

  afterAll(async () => {
    await exiftool.end();
    await rm(dir, { recursive: true, force: true });
  });

  async function tagsOf(data: Buffer): Promise<Record<string, unknown>> {
    const file = join(dir, "out.jpg");
    await writeFile(file, data);
    const record = await exiftool.readRaw(file, ["-G1", "-s", "-a"]);
    return Object.fromEntries(Object.entries(record).filter(([key]) => /^(?:IFD|ExifIFD|GPS|XMP|IPTC|MakerNotes|Photoshop)/.test(key)));
  }

  it("keeps the source's own oriented size and writes the capture time with its offset and the given credit only", async () => {
    const out = await encodeDownload(source(), {
      takenAt: "2026-09-10T14:31:53",
      utcOffset: "-03:30",
      artist: "Ada Fictitious",
      copyright: "(c) 2026 Ada Fictitious",
    });
    expect([out.width, out.height]).toEqual([60, 90]);
    const tags = await tagsOf(out.data);
    expect(tags["IFD0:Artist"]).toBe("Ada Fictitious");
    expect(tags["IFD0:Copyright"]).toBe("(c) 2026 Ada Fictitious");
    expect(tags["ExifIFD:DateTimeOriginal"]).toBe("2026:09:10 14:31:53");
    expect(tags["ExifIFD:OffsetTimeOriginal"]).toBe("-03:30");
    expect(Object.keys(tags).filter((key) => /GPS|Make|XMP|IPTC|MakerNotes|Photoshop|IFD1/.test(key))).toEqual([]);
  });

  it("does not copy the source's own Artist: only what the caller passes", async () => {
    const out = await encodeDownload(source(), { takenAt: "2026-09-10T14:31:53", utcOffset: null });
    const tags = await tagsOf(out.data);
    expect(Object.keys(tags).filter((key) => /Artist|Copyright|Offset/.test(key))).toEqual([]);
  });

  it("writes a non-ASCII credit that reads back whole (sharp's withExif would turn it into question marks)", async () => {
    const out = await encodeDownload(source(), {
      takenAt: "2026-01-02T03:04:05",
      utcOffset: null,
      artist: "Ада Фиктивная",
      copyright: "© 2026 Ada Fictitious",
    });
    const tags = await tagsOf(out.data);
    expect(tags["IFD0:Artist"]).toBe("Ада Фиктивная");
    expect(tags["IFD0:Copyright"]).toBe("© 2026 Ada Fictitious");
  });

  it("is a JPEG that sharp still decodes, at the same pixels", async () => {
    const out = await encodeDownload(source(), { takenAt: "2026-01-02T03:04:05", utcOffset: null });
    const meta = await sharp(out.data).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 60, 90]);
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });
});
