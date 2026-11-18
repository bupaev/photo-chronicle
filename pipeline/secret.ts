/**
 * `CHRONICLE_SECRET`, the key of the unlisted links, must be a real key: anyone who guesses it can
 * compute every unlisted address. A hand-typed phrase is not one, so the pipeline refuses short and
 * obvious values; `pnpm secret:new` prints a good one (32 random bytes).
 */

/** At least this many bytes, and about this many bits of entropy by the character statistics below. */
const MIN_BYTES = 32;
const MIN_BITS = 100;
const OBVIOUS = ["changeme", "change-me", "password", "passw0rd", "example", "qwerty", "12345678", "not-a-real", "your-secret", "replace-me", "xxxxxxxx"];

/** Shannon entropy of the characters, times the length: a ceiling for what repeated or patterned text can hold. */
function estimatedBits(secret: string): number {
  const counts = new Map<string, number>();
  for (const character of secret) counts.set(character, (counts.get(character) ?? 0) + 1);
  const length = [...secret].length;
  let perCharacter = 0;
  for (const count of counts.values()) perCharacter -= (count / length) * Math.log2(count / length);
  return perCharacter * length;
}

/** Whether the text is one shorter piece repeated (with a partial copy at the end). */
function isRepetition(secret: string): boolean {
  for (let period = 1; period <= secret.length / 2; period++) {
    let same = true;
    for (let i = period; i < secret.length && same; i++) same = secret[i] === secret[i - period];
    if (same) return true;
  }
  return false;
}

/** What is wrong with `secret` as a key, or undefined when it is fine. The message never contains it. */
export function unlistedSecretProblem(secret: string): string | undefined {
  if (Buffer.byteLength(secret) < MIN_BYTES) {
    return `it is shorter than ${MIN_BYTES} bytes`;
  }
  const lower = secret.toLowerCase();
  if (OBVIOUS.some((word) => lower.includes(word))) return "it contains an obvious word or sequence";
  if (isRepetition(secret)) return "it is one short piece repeated";
  if (estimatedBits(secret) < MIN_BITS) return "it has too little variety (repeats or a pattern)";
  return undefined;
}
