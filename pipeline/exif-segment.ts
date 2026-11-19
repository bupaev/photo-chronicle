/**
 * Writes the EXIF block of a photo's download by hand: a little-endian TIFF with an IFD0 (Artist, Copyright,
 * the pointer to the Exif IFD) and an Exif IFD (ExifVersion, DateTimeOriginal, OffsetTimeOriginal, ColorSpace)
 * and the structural tags a validator asks for (ComponentsConfiguration, the pixel size, YCbCrPositioning), wrapped in an APP1 segment. It exists because sharp's `withExif` (libvips) turns every character outside
 * ASCII into `?` or `(C)`, and a copyright line or a name often has one; here the text is written as UTF-8
 * bytes, as ExifTool writes it. Nothing else can get into the file this way: no GPS, no maker notes, no
 * thumbnail. Pure.
 */

type ExifFields = {
  /** Pixels of the image the block goes into (ExifImageWidth and ExifImageHeight). */
  width: number;
  height: number;
  /** `2026:09:10 14:31:53` (the EXIF form, local time). */
  dateTimeOriginal: string;
  /** `+01:00`; absent when the zone is unknown. */
  offsetTimeOriginal?: string;
  artist?: string;
  copyright?: string;
};

const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const UNDEFINED = 7;

type Entry = { tag: number; type: number; count: number; value: Buffer };

const text = (value: string): Buffer => Buffer.from(`${value}\0`, "utf8");

function entry(tag: number, type: number, value: Buffer, count?: number): Entry {
  const size = type === SHORT ? 2 : type === LONG ? 4 : 1;
  return { tag, type, count: count ?? value.length / size, value };
}

function short(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function long(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

/** The entries of one IFD, then its out-of-line values, laid out from `start` (the offset of the IFD in the TIFF). */
function layout(entries: readonly Entry[], start: number, pointerValues: ReadonlyMap<number, number>): { ifd: Buffer; data: Buffer; size: number } {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const ifdSize = 2 + sorted.length * 12 + 4;
  const ifd = Buffer.alloc(ifdSize);
  ifd.writeUInt16LE(sorted.length, 0);
  const chunks: Buffer[] = [];
  let dataOffset = start + ifdSize;
  sorted.forEach((item, index) => {
    const at = 2 + index * 12;
    ifd.writeUInt16LE(item.tag, at);
    ifd.writeUInt16LE(item.type, at + 2);
    ifd.writeUInt32LE(item.count, at + 4);
    const pointer = pointerValues.get(item.tag);
    if (pointer !== undefined) {
      ifd.writeUInt32LE(pointer, at + 8);
    } else if (item.value.length <= 4) {
      item.value.copy(ifd, at + 8);
    } else {
      ifd.writeUInt32LE(dataOffset, at + 8);
      // Out-of-line values start on an even offset.
      const padded = item.value.length % 2 === 0 ? item.value : Buffer.concat([item.value, Buffer.alloc(1)]);
      chunks.push(padded);
      dataOffset += padded.length;
    }
  });
  // The next-IFD offset (last four bytes) stays 0: no thumbnail IFD.
  return { ifd, data: Buffer.concat(chunks), size: ifdSize + Buffer.concat(chunks).length };
}

/** The APP1 segment (marker, length, `Exif\0\0`, TIFF) for the given fields. */
export function buildExifSegment(fields: ExifFields): Buffer {
  const exifEntries: Entry[] = [
    // 0231 is the first version that has OffsetTimeOriginal.
    entry(0x9000, UNDEFINED, Buffer.from("0231", "latin1")),
    entry(0x9003, ASCII, text(fields.dateTimeOriginal)),
    ...(fields.offsetTimeOriginal === undefined ? [] : [entry(0x9011, ASCII, text(fields.offsetTimeOriginal))]),
    // Y, Cb, Cr, none: what a JPEG's components are.
    entry(0x9101, UNDEFINED, Buffer.from([1, 2, 3, 0])),
    // 1 = sRGB: the file has no ICC profile, its pixels are sRGB.
    entry(0xa001, SHORT, short(1), 1),
    entry(0xa002, LONG, long(fields.width), 1),
    entry(0xa003, LONG, long(fields.height), 1),
  ];
  const ifd0Entries: Entry[] = [
    ...(fields.artist === undefined ? [] : [entry(0x013b, ASCII, text(fields.artist))]),
    ...(fields.copyright === undefined ? [] : [entry(0x8298, ASCII, text(fields.copyright))]),
    // 1 = centred, as every JPEG encoder writes it.
    entry(0x0213, SHORT, short(1), 1),
    entry(0x8769, LONG, Buffer.alloc(4), 1),
  ];
  const ifd0Start = 8;
  // The Exif IFD follows IFD0 and its data; its offset is needed inside IFD0, whose size does not depend on it.
  const probe = layout(ifd0Entries, ifd0Start, new Map([[0x8769, 0]]));
  const exifStart = ifd0Start + probe.size;
  const ifd0 = layout(ifd0Entries, ifd0Start, new Map([[0x8769, exifStart]]));
  const exif = layout(exifEntries, exifStart, new Map());
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
  const tiff = Buffer.concat([header, ifd0.ifd, ifd0.data, exif.ifd, exif.data]);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  if (payload.length + 2 > 0xffff) throw new Error("the EXIF block is too large");
  const segment = Buffer.alloc(4);
  segment.writeUInt16BE(0xffe1, 0);
  segment.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([segment, payload]);
}

/** The JPEG with `segment` right after its SOI and its JFIF APP0 (if any); the JPEG must carry no EXIF of its own. */
export function injectSegment(jpeg: Buffer, segment: Buffer): Buffer {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG");
  let at = 2;
  if (jpeg[at] === 0xff && jpeg[at + 1] === 0xe0) at += 2 + jpeg.readUInt16BE(at + 2);
  if (jpeg[at] === 0xff && jpeg[at + 1] === 0xe1) throw new Error("the JPEG already has an APP1 segment");
  return Buffer.concat([jpeg.subarray(0, at), segment, jpeg.subarray(at)]);
}
