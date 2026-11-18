/**
 * Share links (phase 3 of access control, docs/access-control.md): the record of one share and the
 * file that holds them, `shares.json`. Pure: the same rules are used by the CLI that writes the file
 * (`scripts/gate-lib/shares-store.ts`), by the build that reads it (`lib/build/share.ts`) and, in PHP,
 * by the gate (`gate/lib/shares.php`, kept equal by the cases of `gate/tests/share-id-cases.json`).
 *
 * A share is a capability: whoever has `/s/<id>` and the id is in the file, unexpired, sees the public
 * site plus the one item shared. The id is 128 random bits as 22 characters of base64url, not a
 * signed token, because revoking needs the list anyway.
 */
import { z } from "zod";

/**
 * The canonical spelling of 128 bits in base64url: 22 characters, and the last one carries only 4
 * bits, so it is one of `A`, `Q`, `g`, `w` (the others would be the same bytes spelled differently,
 * which the gate refuses). One spelling means one string per share.
 */
export const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{21}[AQgw]$/;

/** A share lasts 14 days unless told otherwise, and never more than 90 from the day it is made or extended. */
export const SHARE_DEFAULT_DAYS = 14;
export const SHARE_MAX_DAYS = 90;
const DAY_SECONDS = 86_400;

export type ShareKind = "album" | "story" | "photo";

/** The page the share link lands on: the shared item at its ordinary URL (the same as `collectionHref`/`photoHref`). */
export function sharePath(kind: ShareKind, target: string): string {
  return `/${kind}/${encodeURIComponent(target)}/`;
}

const recordSchema = z
  .object({
    id: z.string().regex(SHARE_ID_PATTERN),
    kind: z.enum(["album", "story", "photo"]),
    // An album, story or photo id: printable, no slash, nothing a path could read as more than one segment.
    target: z.string().min(1).max(200).regex(/^[^\u0000-\u001f\u007f/\\]+$/),
    path: z.string(),
    created: z.number().int().positive(),
    expires: z.number().int().positive(),
    note: z.string().min(1).max(500).optional(),
  })
  .strict()
  .refine((record) => record.path === sharePath(record.kind, record.target), "path does not match the target")
  .refine((record) => record.expires > record.created, "expires before it was created");

export type ShareRecord = z.infer<typeof recordSchema>;

const fileSchema = z
  .object({ version: z.literal(1), shares: z.array(recordSchema) })
  .strict()
  .refine((file) => new Set(file.shares.map((record) => record.id)).size === file.shares.length, "duplicate share id");

export type SharesFile = z.infer<typeof fileSchema>;

export const EMPTY_SHARES: SharesFile = { version: 1, shares: [] };

/** Reads what `serializeShares` writes; anything else is an error naming the problem, never an id. */
export function parseShares(text: string): SharesFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("shares.json is not valid JSON.");
  }
  const result = fileSchema.safeParse(data);
  if (!result.success) {
    // The issue paths and messages only: never the data, which holds ids.
    const issue = result.error.issues[0];
    const where = issue === undefined ? "" : ` (${issue.path.filter((part) => typeof part === "string").join(".") || "file"}: ${issue.message})`;
    throw new Error(`shares.json has an unknown format${where}.`);
  }
  return result.data;
}

export function serializeShares(file: SharesFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Active while `expires > now`: the boundary second counts as expired (the gate decides the same). */
export function isActive(record: Pick<ShareRecord, "expires">, now: number): boolean {
  return record.expires > now;
}

/** The expiry `days` from `now`, in unix seconds. */
export function expiryAfter(now: number, days: number): number {
  return now + days * DAY_SECONDS;
}

/** A whole number of days from 1 to the maximum; anything else is an error. */
export function validateDays(days: number): number {
  if (!Number.isInteger(days) || days < 1 || days > SHARE_MAX_DAYS) {
    throw new Error(`--days must be a whole number from 1 to ${SHARE_MAX_DAYS}.`);
  }
  return days;
}
