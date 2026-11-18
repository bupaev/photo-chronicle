import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SHARE_ID_PATTERN, isActive, parseShares } from "@/lib/shares";
import type { ShareRecord } from "@/lib/shares";

/**
 * The share a build is made for (`pnpm share`): `CHRONICLE_AUDIENCE=share` names it by
 * `CHRONICLE_SHARE_ID` and says where the store is (`CHRONICLE_SHARES_FILE`, default
 * `.chronicle-private/shares.json`). The build reads the record from the store itself, so the target
 * and the expiry cannot disagree with it. An unknown or expired share fails the build, and no message
 * says the id (a build log must not hold one).
 */
export function loadShare(env: NodeJS.ProcessEnv, nowSeconds: number, cwd = process.cwd()): ShareRecord {
  const id = env["CHRONICLE_SHARE_ID"]?.trim() ?? "";
  if (!SHARE_ID_PATTERN.test(id)) throw new Error("CHRONICLE_SHARE_ID is missing or is not a share id.");
  const file = resolve(cwd, env["CHRONICLE_SHARES_FILE"]?.trim() || join(env["CHRONICLE_STAGING_DIR"]?.trim() || ".chronicle-private", "shares.json"));
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error("The shares store cannot be read; the share is unknown.");
  }
  const record = parseShares(text).shares.find((share) => share.id === id);
  if (record === undefined) throw new Error("The share is not in the shares store (revoked, or never made).");
  if (!isActive(record, nowSeconds)) throw new Error("The share has expired; extend it or prune it.");
  return record;
}

let cached: ShareRecord | undefined;

/** The share of this build; call it only when the audience is `share`. */
export function currentShare(): ShareRecord {
  cached ??= loadShare(process.env, Math.floor(Date.now() / 1000));
  return cached;
}
