import { describe, expect, it } from "vitest";
import { crc32 } from "./crc32";

const text = (value: string) => new TextEncoder().encode(value);

/** The textbook bit-by-bit definition, to compare the fast version with. */
function reference(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

describe("crc32", () => {
  it("matches the published check values", () => {
    expect(crc32(text(""))).toBe(0);
    expect(crc32(text("a"))).toBe(0xe8b7be43);
    expect(crc32(text("abc"))).toBe(0x352441c2);
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(text("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339);
    expect(crc32(new Uint8Array(32))).toBe(0x190a55ad);
    expect(crc32(new Uint8Array(32).fill(0xff))).toBe(0xff6cab0b);
  });

  it("agrees with the bit-by-bit definition at every length and alignment", () => {
    const data = new Uint8Array(300);
    let state = 12345;
    for (let i = 0; i < data.length; i += 1) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      data[i] = state >>> 24;
    }
    for (let start = 0; start < 9; start += 1) {
      for (let length = 0; length < 70; length += 1) {
        const slice = data.subarray(start, start + length);
        expect(crc32(slice), `${start}+${length}`).toBe(reference(slice));
      }
    }
    expect(crc32(data)).toBe(reference(data));
  });

  it("continues from an earlier value, whatever the chunking", () => {
    const data = text("Photo Chronicle keeps its checksums incremental, chunk after chunk.");
    const whole = crc32(data);
    for (const size of [1, 3, 7, 8, 9, 64]) {
      let running = 0;
      for (let at = 0; at < data.length; at += size) running = crc32(data.subarray(at, at + size), running);
      expect(running, `chunks of ${size}`).toBe(whole);
    }
  });
});
