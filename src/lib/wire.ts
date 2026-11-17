/**
 * Decoding a list of records fetched from one of the site's JSON projections (`/data/*.json`).
 * Validation happens here, at the boundary, with small hand-written guards instead of Zod (which
 * would be shipped to every visitor). A single malformed record is dropped, so one odd photo does
 * not hide the rest; a file that is not a list, or from which nothing at all could be decoded, is
 * an error (a changed format, a truncated upload), never an empty success.
 */
export function decodeList<T>(
  value: unknown,
  decodeOne: (record: unknown) => T | null,
  what: string,
): T[] {
  if (!Array.isArray(value)) throw new Error(`${what}: expected a list`);
  const decoded = value.flatMap((record: unknown) => {
    const entry = decodeOne(record);
    return entry === null ? [] : [entry];
  });
  if (value.length > 0 && decoded.length === 0) {
    throw new Error(`${what}: none of the ${value.length} records could be decoded`);
  }
  return decoded;
}
