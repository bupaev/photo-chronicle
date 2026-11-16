import { thumbHashToAverageRGBA } from "thumbhash";

function toHex(channel: number): string {
  const value = Math.round(Math.min(1, Math.max(0, channel)) * 255);
  return value.toString(16).padStart(2, "0");
}

/** Average colour of a base64 ThumbHash as six lowercase hex digits (no `#`). */
export function thumbhashToHex(thumbhash: string): string {
  const bytes = Uint8Array.from(Buffer.from(thumbhash, "base64"));
  const { r, g, b } = thumbHashToAverageRGBA(bytes);
  return `${toHex(r)}${toHex(g)}${toHex(b)}`;
}
