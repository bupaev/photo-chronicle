import { describe, expect, it } from "vitest";
import { crc32 } from "./crc32";
import { createZipWriter } from "./zip";

type Source = { name: string; data: Uint8Array; declaredSize?: number };

function pattern(length: number, seed: number): Uint8Array {
  const data = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state >>> 24;
  }
  return data;
}

type Options = { threshold?: number; maxEntries?: number };

async function build(sources: Source[], options: Options = {}, chunk = 1000): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const writer = createZipWriter({
    sink: (part) => {
      parts.push(part);
    },
    modified: new Date(2026, 10, 18, 12, 30, 10),
    ...options,
  });
  for (const source of sources) {
    const pieces: Uint8Array[] = [];
    for (let at = 0; at < source.data.length; at += chunk) pieces.push(source.data.subarray(at, at + chunk));
    await writer.addFile(source.name, source.declaredSize ?? source.data.length, pieces);
  }
  await writer.finish();
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

type Listed = { name: string; crc: number; size: number; offset: number; flags: number; method: number };

/** A reader of the central directory, ZIP64 included, that trusts nothing but the end of the file. */
function readArchive(zip: Uint8Array): { entries: Listed[]; zip64: boolean; bytesOf: (entry: Listed) => Uint8Array } {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const u64 = (at: number) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 0x1_0000_0000;
  const end = zip.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  let count = view.getUint16(end + 10, true);
  let size = view.getUint32(end + 12, true);
  let offset = view.getUint32(end + 16, true);
  let zip64 = false;
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    zip64 = true;
    expect(view.getUint32(end - 20, true)).toBe(0x07064b50);
    const recordAt = u64(end - 20 + 8);
    expect(view.getUint32(recordAt, true)).toBe(0x06064b50);
    expect(u64(recordAt + 4)).toBe(44);
    count = u64(recordAt + 32);
    size = u64(recordAt + 40);
    offset = u64(recordAt + 48);
    expect(recordAt + 56 + 20).toBe(end);
  }
  expect(offset + size + (zip64 ? 56 + 20 : 0)).toBe(end);
  const entries: Listed[] = [];
  let at = offset;
  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    let compressed = view.getUint32(at + 20, true);
    let uncompressed = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    let local = view.getUint32(at + 42, true);
    const name = new TextDecoder("utf-8", { fatal: true }).decode(zip.subarray(at + 46, at + 46 + nameLength));
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra < extraEnd) {
      const id = view.getUint16(extra, true);
      const length = view.getUint16(extra + 2, true);
      if (id === 1) {
        let field = extra + 4;
        if (uncompressed === 0xffffffff) {
          uncompressed = u64(field);
          field += 8;
        }
        if (compressed === 0xffffffff) {
          compressed = u64(field);
          field += 8;
        }
        if (local === 0xffffffff) local = u64(field);
      }
      extra += 4 + length;
    }
    expect(compressed).toBe(uncompressed);
    entries.push({ name, crc, size: uncompressed, offset: local, flags, method });
    at = extraEnd;
  }
  expect(at).toBe(offset + size);
  const bytesOf = (entry: Listed): Uint8Array => {
    expect(view.getUint32(entry.offset, true)).toBe(0x04034b50);
    const nameLength = view.getUint16(entry.offset + 26, true);
    const extraLength = view.getUint16(entry.offset + 28, true);
    const from = entry.offset + 30 + nameLength + extraLength;
    return zip.subarray(from, from + entry.size);
  };
  return { entries, zip64, bytesOf };
}

const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((byte, index) => byte === b[index]);

const sources: Source[] = [
  { name: "album/01-fx-001.jpg", data: pattern(5000, 1) },
  { name: "album/02-fx-002.mp4", data: pattern(70_001, 2) },
  { name: "album/03-пустой.jpg", data: new Uint8Array(0) },
  { name: "album/04-fx-004.jpg", data: pattern(1, 4) },
];

describe("the ZIP writer", () => {
  it("writes STORED entries in order with their CRCs, sizes and UTF-8 names", async () => {
    const zip = await build(sources);
    const archive = readArchive(zip);
    expect(archive.zip64).toBe(false);
    expect(archive.entries.map((entry) => entry.name)).toEqual(sources.map((source) => source.name));
    for (const [index, entry] of archive.entries.entries()) {
      const source = sources[index];
      expect(entry.method).toBe(0);
      expect(entry.flags & 0x0800, "UTF-8 flag").toBe(0x0800);
      expect(entry.size).toBe(source?.data.length);
      expect(entry.crc).toBe(crc32(source?.data ?? new Uint8Array(0)));
      expect(same(archive.bytesOf(entry), source?.data)).toBe(true);
    }
  });

  it("is the files plus a little framing", async () => {
    const zip = await build(sources);
    const payload = sources.reduce((sum, source) => sum + source.data.length, 0);
    expect(zip.length).toBeGreaterThan(payload);
    expect(zip.length - payload).toBeLessThan(600);
  });

  it("uses ZIP64 for an entry at the threshold and for offsets beyond it", async () => {
    const zip = await build(sources, { threshold: 5000 });
    const archive = readArchive(zip);
    expect(archive.entries.map((entry) => [entry.name, entry.size])).toEqual(
      sources.map((source) => [source.name, source.data.length]),
    );
    for (const [index, entry] of archive.entries.entries()) {
      expect(entry.crc).toBe(crc32(sources[index]?.data ?? new Uint8Array(0)));
      expect(same(archive.bytesOf(entry), sources[index]?.data)).toBe(true);
    }
    // The directory starts beyond 5000 bytes: the end of the archive is ZIP64 as well.
    expect(archive.zip64).toBe(true);
  });

  it("uses the ZIP64 end record above the entry limit", async () => {
    const many: Source[] = Array.from({ length: 9 }, (_, index) => ({
      name: `f/${String(index).padStart(2, "0")}.jpg`,
      data: pattern(10 + index, index),
    }));
    const zip = await build(many, { maxEntries: 8 });
    const archive = readArchive(zip);
    expect(archive.zip64).toBe(true);
    expect(archive.entries).toHaveLength(9);
    const classic = readArchive(await build(many.slice(0, 8), { maxEntries: 8 }));
    expect(classic.zip64).toBe(false);
  });

  it("writes an entry of exactly the threshold size as ZIP64 (the marker value itself is reserved)", async () => {
    const data = pattern(64, 9);
    const archive = readArchive(await build([{ name: "a.jpg", data }], { threshold: 64 }));
    expect(archive.entries[0]?.size).toBe(64);
    expect(archive.zip64).toBe(true);
  });

  it("refuses a file that outgrew its declared size past the classic limit, and bad names", async () => {
    await expect(build([{ name: "a.jpg", data: pattern(100, 1), declaredSize: 10 }], { threshold: 50 })).rejects.toThrow(
      /does not fit/,
    );
    for (const name of ["", "/a.jpg", "../a.jpg", "a//b.jpg", "a\\b.jpg", "./a.jpg"]) {
      await expect(build([{ name, data: pattern(1, 1) }])).rejects.toThrow(/valid ZIP entry name/);
    }
    await expect(
      build([
        { name: "a.jpg", data: pattern(1, 1) },
        { name: "a.jpg", data: pattern(1, 2) },
      ]),
    ).rejects.toThrow(/Duplicate/);
  });

  it("waits for the sink and takes an async body", async () => {
    const order: string[] = [];
    const writer = createZipWriter({
      sink: async () => {
        await Promise.resolve();
        order.push("sink");
      },
    });
    async function* body(): AsyncGenerator<Uint8Array> {
      order.push("read");
      yield pattern(4, 1);
      order.push("read");
    }
    await writer.addFile("a.jpg", 4, body());
    await writer.finish();
    expect(order.slice(0, 3)).toEqual(["sink", "read", "sink"]);
  });
});
