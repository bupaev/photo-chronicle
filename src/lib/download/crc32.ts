/**
 * CRC-32 (IEEE 802.3, the one ZIP uses), table driven, eight bytes at a time. Incremental: pass the
 * value returned for the earlier bytes as `previous` and the result is the checksum of the whole.
 */

/** `TABLES[k][b]`: the checksum of byte `b` followed by `k` zero bytes (slicing-by-8). */
const TABLES: Uint32Array[] = (() => {
  const base = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    base[n] = c >>> 0;
  }
  const tables = [base];
  for (let k = 1; k < 8; k += 1) {
    const previous = tables[k - 1] ?? base;
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      const c = previous[n] ?? 0;
      table[n] = ((base[c & 0xff] ?? 0) ^ (c >>> 8)) >>> 0;
    }
    tables.push(table);
  }
  return tables;
})();

const [T0, T1, T2, T3, T4, T5, T6, T7] = TABLES as [
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
];

/** The CRC-32 of `bytes`, continuing from `previous` (0 for the start). An unsigned 32-bit number. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let c = ~previous >>> 0;
  let i = 0;
  const end8 = bytes.length - 8;
  for (; i <= end8; i += 8) {
    const a = ((bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24)) ^ c;
    c =
      (T7[a & 0xff] ?? 0) ^
      (T6[(a >>> 8) & 0xff] ?? 0) ^
      (T5[(a >>> 16) & 0xff] ?? 0) ^
      (T4[a >>> 24] ?? 0) ^
      (T3[bytes[i + 4] ?? 0] ?? 0) ^
      (T2[bytes[i + 5] ?? 0] ?? 0) ^
      (T1[bytes[i + 6] ?? 0] ?? 0) ^
      (T0[bytes[i + 7] ?? 0] ?? 0);
  }
  for (; i < bytes.length; i += 1) c = (T0[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  return ~c >>> 0;
}
