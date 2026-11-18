/**
 * The share links: `shares.json`, which `pnpm share` edits locally and the owner uploads to the
 * server (docs/publishing.md) next to `users.json`. The gate reads it (gate/lib/shares.php). The
 * file format and its rules are in `src/lib/shares.ts`; this is the Node side: making ids, the
 * edits, and writing the file the way `users.json` is written (mode 600, replaced in one step).
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  EMPTY_SHARES,
  SHARE_DEFAULT_DAYS,
  SHARE_MAX_DAYS,
  expiryAfter,
  isActive,
  parseShares,
  serializeShares,
  sharePath,
  validateDays,
} from "../../src/lib/shares.ts";
import type { ShareKind, ShareRecord, SharesFile } from "../../src/lib/shares.ts";
import { writePrivateFile } from "./users-store.ts";

/** 128 random bits as 22 characters of base64url: the canonical spelling (`SHARE_ID_PATTERN`). */
export function newShareId(): string {
  return randomBytes(16).toString("base64url");
}

type NewShare = {
  kind: ShareKind;
  target: string;
  /** Default 14; 1 to 90. */
  days?: number | undefined;
  note?: string | undefined;
  now: number;
  /** Only a test fixes it. */
  id?: string;
};

/** The file with one more share. The record is checked by writing it through the parser, so a bad one never reaches the disk. */
export function addShare(file: SharesFile, input: NewShare): { file: SharesFile; share: ShareRecord } {
  const days = validateDays(input.days ?? SHARE_DEFAULT_DAYS);
  const note = input.note?.trim();
  const share: ShareRecord = {
    id: input.id ?? newShareId(),
    kind: input.kind,
    target: input.target,
    path: sharePath(input.kind, input.target),
    created: input.now,
    expires: expiryAfter(input.now, days),
    ...(note === undefined || note === "" ? {} : { note }),
  };
  const next = parseShares(serializeShares({ version: 1, shares: [...file.shares, share] }));
  return { file: next, share };
}

/** The share with an expiry counted from `now`, never more than the maximum from `now` (a longer ask is capped, and `capped` says so). */
export function extendShare(
  file: SharesFile,
  id: string,
  days: number,
  now: number,
): { file: SharesFile; share: ShareRecord; capped: boolean } {
  if (!Number.isInteger(days) || days < 1) throw new Error(`--days must be a whole number of at least 1.`);
  const capped = days > SHARE_MAX_DAYS;
  const share = file.shares.find((record) => record.id === id);
  if (share === undefined) throw new Error("There is no such share.");
  const extended: ShareRecord = { ...share, expires: expiryAfter(now, Math.min(days, SHARE_MAX_DAYS)) };
  return {
    file: { version: 1, shares: file.shares.map((record) => (record.id === id ? extended : record)) },
    share: extended,
    capped,
  };
}

export function removeShare(file: SharesFile, id: string): { file: SharesFile; share: ShareRecord } {
  const share = file.shares.find((record) => record.id === id);
  if (share === undefined) throw new Error("There is no such share.");
  return { file: { version: 1, shares: file.shares.filter((record) => record.id !== id) }, share };
}

/** The file without its expired shares, and the ones that were dropped. */
export function pruneShares(file: SharesFile, now: number): { file: SharesFile; removed: ShareRecord[] } {
  const removed = file.shares.filter((record) => !isActive(record, now));
  return { file: { version: 1, shares: file.shares.filter((record) => isActive(record, now)) }, removed };
}

/** The file, or an empty list when it does not exist yet. */
export async function readShares(path: string): Promise<SharesFile> {
  const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? EMPTY_SHARES : parseShares(text);
}

/** Atomic and private, like `users.json` (`writePrivateFile`). */
export async function writeShares(path: string, file: SharesFile): Promise<void> {
  await writePrivateFile(path, serializeShares(file));
}

/**
 * Reads the file NOW, applies one change to it and writes it: never a snapshot taken earlier (a build can
 * take a while, and the file may have changed), so only this command's change is made. There is no lock
 * across processes: one owner runs the CLI, and two `pnpm share` at the same moment can lose one change
 * (accepted, docs/access-control.md).
 */
export async function updateShares<T>(path: string, change: (file: SharesFile) => { file: SharesFile; result: T }): Promise<T> {
  const { file, result } = change(await readShares(path));
  await writeShares(path, file);
  return result;
}
