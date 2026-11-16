import { thumbHashToDataURL } from "thumbhash";

/** Build-time only: a tiny PNG data URL decoded from a base64 ThumbHash. */
export function placeholderDataUrl(thumbhash: string): string {
  return thumbHashToDataURL(Uint8Array.from(Buffer.from(thumbhash, "base64")));
}
