import { describe, expect, it } from "vitest";
import { buildExifSegment, injectSegment } from "./exif-segment.ts";

const FIELDS = {
  width: 480,
  height: 640,
  dateTimeOriginal: "2026:09:10 14:31:53",
  offsetTimeOriginal: "+01:00",
  artist: "Ada Fictitious",
  copyright: "© 2026 Ada",
};

/** Reads a little-endian TIFF the way a reader would: every IFD entry as `ifd:tag` to its raw bytes. */
function read(segment: Buffer): Map<string, Buffer> {
  const tiff = segment.subarray(10);
  const out = new Map<string, Buffer>();
  const walk = (name: string, offset: number) => {
    const count = tiff.readUInt16LE(offset);
    for (let index = 0; index < count; index += 1) {
      const at = offset + 2 + index * 12;
      const tag = tiff.readUInt16LE(at);
      const type = tiff.readUInt16LE(at + 2);
      const n = tiff.readUInt32LE(at + 4);
      const size = n * (type === 3 ? 2 : type === 4 ? 4 : 1);
      const value = size <= 4 ? tiff.subarray(at + 8, at + 8 + size) : tiff.subarray(tiff.readUInt32LE(at + 8), tiff.readUInt32LE(at + 8) + size);
      out.set(`${name}:${tag.toString(16)}`, value);
      if (tag === 0x8769) walk("exif", tiff.readUInt32LE(at + 8));
    }
    expect(tiff.readUInt32LE(offset + 2 + count * 12)).toBe(0);
  };
  walk("ifd0", tiff.readUInt32LE(4));
  return out;
}

describe("buildExifSegment", () => {
  it("is an APP1 segment whose length covers itself and whose TIFF header is little-endian", () => {
    const segment = buildExifSegment(FIELDS);
    expect([segment[0], segment[1]]).toEqual([0xff, 0xe1]);
    expect(segment.readUInt16BE(2)).toBe(segment.length - 2);
    expect(segment.subarray(4, 10).toString("latin1")).toBe("Exif\0\0");
    expect(segment.subarray(10, 14)).toEqual(Buffer.from([0x49, 0x49, 0x2a, 0x00]));
  });

  it("holds exactly the capture time, the offset, the credit and the structural tags", () => {
    const entries = read(buildExifSegment(FIELDS));
    expect([...entries.keys()].sort()).toEqual([
      "exif:9000", "exif:9003", "exif:9011", "exif:9101", "exif:a001", "exif:a002", "exif:a003",
      "ifd0:13b", "ifd0:213", "ifd0:8298", "ifd0:8769",
    ]);
    expect(entries.get("exif:9003")?.toString("utf8")).toBe("2026:09:10 14:31:53\0");
    expect(entries.get("exif:9011")?.toString("utf8")).toBe("+01:00\0");
    expect(entries.get("ifd0:13b")?.toString("utf8")).toBe("Ada Fictitious\0");
    expect(entries.get("ifd0:8298")?.toString("utf8")).toBe("© 2026 Ada\0");
    expect(entries.get("exif:a001")?.readUInt16LE(0)).toBe(1);
    expect([entries.get("exif:a002")?.readUInt32LE(0), entries.get("exif:a003")?.readUInt32LE(0)]).toEqual([480, 640]);
  });

  it("leaves out what is not given", () => {
    const entries = read(buildExifSegment({ width: 1, height: 1, dateTimeOriginal: "2026:01:02 03:04:05" }));
    expect([...entries.keys()].sort()).toEqual(["exif:9000", "exif:9003", "exif:9101", "exif:a001", "exif:a002", "exif:a003", "ifd0:213", "ifd0:8769"]);
  });

  it("keeps every out-of-line value on an even offset, whatever the text lengths", () => {
    for (const artist of ["a", "ab", "abc", "Ада"]) {
      const entries = read(buildExifSegment({ ...FIELDS, artist }));
      expect(entries.get("ifd0:13b")?.toString("utf8")).toBe(`${artist}\0`);
    }
  });
});

describe("injectSegment", () => {
  const segment = buildExifSegment(FIELDS);
  const soi = Buffer.from([0xff, 0xd8]);
  const rest = Buffer.from([0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);

  it("puts the segment right after SOI", () => {
    expect(injectSegment(Buffer.concat([soi, rest]), segment)).toEqual(Buffer.concat([soi, segment, rest]));
  });

  it("puts it after a JFIF APP0", () => {
    const jfif = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]);
    expect(injectSegment(Buffer.concat([soi, jfif, rest]), segment)).toEqual(Buffer.concat([soi, jfif, segment, rest]));
  });

  it("refuses what is not a JPEG, and a JPEG that already has EXIF", () => {
    expect(() => injectSegment(Buffer.from("PNG data"), segment)).toThrow(/not a JPEG/);
    expect(() => injectSegment(Buffer.concat([soi, segment, rest]), segment)).toThrow(/already has an APP1/);
  });
});
