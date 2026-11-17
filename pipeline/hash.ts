import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export type SourceHashes = {
  /** Hex SHA-256 of the file bytes. */
  sourceHash: string;
  /** First 8 hex chars of SHA-256(file bytes + serialized encoding settings). */
  hash8: string;
};

/** Streams the file once and derives both hashes. */
export async function hashSource(
  file: string,
  serializedSettings: string,
): Promise<SourceHashes> {
  const content = createHash("sha256");
  const withSettings = createHash("sha256");
  for await (const chunk of createReadStream(file)) {
    content.update(chunk);
    withSettings.update(chunk);
  }
  withSettings.update(serializedSettings);
  return {
    sourceHash: content.digest("hex"),
    hash8: withSettings.digest("hex").slice(0, 8),
  };
}
