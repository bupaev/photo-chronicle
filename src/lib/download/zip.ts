import { crc32 } from "./crc32";

/**
 * A streaming ZIP writer for files that do not compress (JPEG, MP4): every entry is STORED, so the
 * archive is the files plus a little framing, and the writer never holds more than one chunk.
 *
 * The CRC of a file is known only after its last byte, so each entry is written with a data
 * descriptor (flag bit 3): local header, the bytes, then the CRC and the sizes; the central
 * directory at the end carries them again. Names are UTF-8 (flag bit 11).
 *
 * ZIP64 is used where the classic fields cannot hold a value (the format's marker is the largest
 * one, so a value equal to it also needs ZIP64):
 *  - an entry of `threshold` bytes or more gets 8-byte sizes in its descriptor and a ZIP64 extra field.
 *    That is decided from the size the caller declares before the bytes arrive; a file that turns out
 *    to be larger than that and does not fit the classic fields is an error, never a corrupt archive;
 *  - an entry whose local header starts at `threshold` or beyond gets the offset in a ZIP64 extra field
 *    of its central directory record;
 *  - more than `maxEntries` entries, or a central directory that starts at `threshold` or beyond or
 *    is that big, get the ZIP64 end-of-directory record and locator.
 * `threshold` and `maxEntries` default to the format's limits; the tests lower them.
 */

const CLASSIC_LIMIT = 0xffffffff;
const CLASSIC_ENTRIES = 0xffff;

const LOCAL_SIGNATURE = 0x04034b50;
const DESCRIPTOR_SIGNATURE = 0x08074b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const END64_SIGNATURE = 0x06064b50;
const LOCATOR64_SIGNATURE = 0x07064b50;

const FLAG_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;
const VERSION_CLASSIC = 20;
const VERSION_ZIP64 = 45;
const ZIP64_EXTRA_ID = 0x0001;

export type ZipSink = (chunk: Uint8Array) => void | Promise<void>;

type ZipOptions = {
  /** Receives the archive in order, chunk by chunk; the writer waits for it before going on. */
  sink: ZipSink;
  /** The modification time written for every entry (default: now). */
  modified?: Date;
  /** The value from which sizes and offsets need ZIP64 (default 0xFFFFFFFF). */
  threshold?: number;
  /** The entry count above which the end of the archive needs ZIP64 (default 65535). */
  maxEntries?: number;
};

type Entry = {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
  zip64Sizes: boolean;
};

type ZipWriter = {
  /**
   * Writes one file. `declaredSize` is what the caller expects the file to be (it decides whether the
   * entry needs ZIP64); the real size is counted. Entries must be added one at a time.
   */
  addFile(name: string, declaredSize: number, body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): Promise<void>;
  /** Writes the central directory. Nothing may be added afterwards. */
  finish(): Promise<void>;
};

/** The DOS time and date fields of a ZIP header (local time, two-second steps, from 1980). */
function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** A little-endian byte writer over a fixed-size buffer. */
class Bytes {
  readonly bytes: Uint8Array;
  private readonly view: DataView;
  private at = 0;

  constructor(length: number) {
    this.bytes = new Uint8Array(length);
    this.view = new DataView(this.bytes.buffer);
  }

  u16(value: number): this {
    this.view.setUint16(this.at, value, true);
    this.at += 2;
    return this;
  }

  u32(value: number): this {
    this.view.setUint32(this.at, value, true);
    this.at += 4;
    return this;
  }

  /** A 64-bit value; JavaScript numbers are exact up to 2^53, far beyond any archive. */
  u64(value: number): this {
    this.view.setUint32(this.at, value % 0x1_0000_0000, true);
    this.view.setUint32(this.at + 4, Math.floor(value / 0x1_0000_0000), true);
    this.at += 8;
    return this;
  }

  raw(data: Uint8Array): this {
    this.bytes.set(data, this.at);
    this.at += data.length;
    return this;
  }
}

/** Entry names are relative, forward-slash paths without dot segments. */
function checkName(name: string): void {
  const invalid =
    name === "" ||
    name.includes("\\") ||
    name.includes("\0") ||
    name.startsWith("/") ||
    name.split("/").some((part) => part === "" || part === "." || part === "..");
  if (invalid) throw new Error(`Not a valid ZIP entry name: ${JSON.stringify(name)}`);
}

export function createZipWriter(options: ZipOptions): ZipWriter {
  const threshold = options.threshold ?? CLASSIC_LIMIT;
  const maxEntries = options.maxEntries ?? CLASSIC_ENTRIES;
  const { time, day } = dosDateTime(options.modified ?? new Date());
  const encoder = new TextEncoder();
  const entries: Entry[] = [];
  const names = new Set<string>();
  let offset = 0;
  let busy = false;
  let finished = false;

  async function emit(chunk: Uint8Array): Promise<void> {
    offset += chunk.length;
    await options.sink(chunk);
  }

  async function addFile(
    name: string,
    declaredSize: number,
    body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  ): Promise<void> {
    if (finished) throw new Error("The archive is already finished");
    if (busy) throw new Error("Files are added one at a time");
    checkName(name);
    if (names.has(name)) throw new Error(`Duplicate ZIP entry name: ${name}`);
    const encoded = encoder.encode(name);
    if (encoded.length > 0xffff) throw new Error("A ZIP entry name is limited to 65535 bytes");
    busy = true;
    try {
      names.add(name);
      const zip64Sizes = declaredSize >= threshold;
      const start = offset;
      // The local header: the CRC and the sizes follow the data (flag bit 3), so they are zero here.
      const extra = zip64Sizes ? new Bytes(20).u16(ZIP64_EXTRA_ID).u16(16).u64(0).u64(0).bytes : new Uint8Array(0);
      const header = new Bytes(30 + encoded.length + extra.length)
        .u32(LOCAL_SIGNATURE)
        .u16(zip64Sizes ? VERSION_ZIP64 : VERSION_CLASSIC)
        .u16(FLAG_DESCRIPTOR | FLAG_UTF8)
        .u16(0)
        .u16(time)
        .u16(day)
        .u32(0)
        .u32(zip64Sizes ? CLASSIC_LIMIT : 0)
        .u32(zip64Sizes ? CLASSIC_LIMIT : 0)
        .u16(encoded.length)
        .u16(extra.length)
        .raw(encoded)
        .raw(extra);
      await emit(header.bytes);

      let crc = 0;
      let size = 0;
      for await (const chunk of body) {
        if (chunk.length === 0) continue;
        crc = crc32(chunk, crc);
        size += chunk.length;
        await emit(chunk);
      }
      if (!zip64Sizes && size >= threshold) {
        throw new Error(`${name} is larger than the ${declaredSize} bytes declared and does not fit a classic ZIP entry`);
      }

      const descriptor = zip64Sizes
        ? new Bytes(24).u32(DESCRIPTOR_SIGNATURE).u32(crc).u64(size).u64(size)
        : new Bytes(16).u32(DESCRIPTOR_SIGNATURE).u32(crc).u32(size).u32(size);
      await emit(descriptor.bytes);
      entries.push({ name: encoded, crc, size, offset: start, zip64Sizes });
    } finally {
      busy = false;
    }
  }

  /** One central directory record. */
  function centralRecord(entry: Entry): Uint8Array {
    const zip64Offset = entry.offset >= threshold;
    const extraLength = (entry.zip64Sizes ? 16 : 0) + (zip64Offset ? 8 : 0);
    const extra = new Bytes(extraLength === 0 ? 0 : 4 + extraLength);
    if (extraLength > 0) {
      extra.u16(ZIP64_EXTRA_ID).u16(extraLength);
      // The order the format fixes: uncompressed size, compressed size, offset.
      if (entry.zip64Sizes) extra.u64(entry.size).u64(entry.size);
      if (zip64Offset) extra.u64(entry.offset);
    }
    const zip64 = extraLength > 0;
    return new Bytes(46 + entry.name.length + extra.bytes.length)
      .u32(CENTRAL_SIGNATURE)
      .u16(zip64 ? VERSION_ZIP64 : VERSION_CLASSIC)
      .u16(zip64 ? VERSION_ZIP64 : VERSION_CLASSIC)
      .u16(FLAG_DESCRIPTOR | FLAG_UTF8)
      .u16(0)
      .u16(time)
      .u16(day)
      .u32(entry.crc)
      .u32(entry.zip64Sizes ? CLASSIC_LIMIT : entry.size)
      .u32(entry.zip64Sizes ? CLASSIC_LIMIT : entry.size)
      .u16(entry.name.length)
      .u16(extra.bytes.length)
      .u16(0)
      .u16(0)
      .u16(0)
      .u32(0)
      .u32(zip64Offset ? CLASSIC_LIMIT : entry.offset)
      .raw(entry.name)
      .raw(extra.bytes).bytes;
  }

  async function finish(): Promise<void> {
    if (finished) throw new Error("The archive is already finished");
    if (busy) throw new Error("A file is still being added");
    finished = true;
    const directoryOffset = offset;
    let directorySize = 0;
    for (const entry of entries) {
      const record = centralRecord(entry);
      directorySize += record.length;
      await emit(record);
    }
    const count = entries.length;
    const zip64 = count > maxEntries || directoryOffset >= threshold || directorySize >= threshold;
    if (zip64) {
      const recordOffset = offset;
      await emit(
        new Bytes(56)
          .u32(END64_SIGNATURE)
          .u64(44)
          .u16(VERSION_ZIP64)
          .u16(VERSION_ZIP64)
          .u32(0)
          .u32(0)
          .u64(count)
          .u64(count)
          .u64(directorySize)
          .u64(directoryOffset).bytes,
      );
      await emit(new Bytes(20).u32(LOCATOR64_SIGNATURE).u32(0).u64(recordOffset).u32(1).bytes);
    }
    await emit(
      new Bytes(22)
        .u32(END_SIGNATURE)
        .u16(0)
        .u16(0)
        .u16(zip64 ? 0xffff : count)
        .u16(zip64 ? 0xffff : count)
        .u32(zip64 ? CLASSIC_LIMIT : directorySize)
        .u32(zip64 ? CLASSIC_LIMIT : directoryOffset)
        .u16(0).bytes,
    );
  }

  return { addFile, finish };
}
