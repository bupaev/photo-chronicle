import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_SHARES, SHARE_ID_PATTERN, parseShares } from "../../src/lib/shares.ts";
import { addShare, extendShare, newShareId, pruneShares, readShares, removeShare, updateShares, writeShares } from "./shares-store.ts";

const NOW = 1_800_000_000;
const DAY = 86_400;
const add = (file = EMPTY_SHARES, over: object = {}) =>
  addShare(file, { kind: "album", target: "summer-2025-06-14", now: NOW, ...over });

describe("newShareId", () => {
  it("is 128 random bits in the canonical spelling, different every time", () => {
    const ids = new Set(Array.from({ length: 200 }, newShareId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(SHARE_ID_PATTERN.test(id), id).toBe(true);
  });
});

describe("addShare", () => {
  it("makes a record of 14 days, with its path, and keeps the others", () => {
    const first = add();
    const second = add(first.file, { kind: "photo", target: "fx 001", note: "  for a friend  " });
    expect(first.share).toMatchObject({ kind: "album", path: "/album/summer-2025-06-14/", created: NOW, expires: NOW + 14 * DAY });
    expect(first.share).not.toHaveProperty("note");
    expect(second.share).toMatchObject({ path: "/photo/fx%20001/", note: "for a friend" });
    expect(second.file.shares).toHaveLength(2);
  });

  it("takes 1 to 90 days and refuses the rest", () => {
    expect(add(EMPTY_SHARES, { days: 90 }).share.expires).toBe(NOW + 90 * DAY);
    expect(add(EMPTY_SHARES, { days: 1 }).share.expires).toBe(NOW + DAY);
    for (const days of [0, 91, 1.5]) expect(() => add(EMPTY_SHARES, { days }), String(days)).toThrow(/1 to 90/);
  });

  it("refuses a target the format cannot carry, so a bad record never reaches the disk", () => {
    for (const target of ["", "a/b", "a\nb"]) expect(() => add(EMPTY_SHARES, { target }), JSON.stringify(target)).toThrow(/shares\.json/);
  });

  it("treats an empty note as none", () => {
    expect(add(EMPTY_SHARES, { note: "   " }).share).not.toHaveProperty("note");
  });
});

describe("extendShare", () => {
  const { file, share } = add(EMPTY_SHARES, { days: 3 });

  it("counts from now, not from the old expiry", () => {
    const later = NOW + 2 * DAY;
    const result = extendShare(file, share.id, 10, later);
    expect(result.share.expires).toBe(later + 10 * DAY);
    expect(result.capped).toBe(false);
    expect(result.file.shares[0]?.created).toBe(NOW);
  });

  it("caps at 90 days from now, and says so", () => {
    const result = extendShare(file, share.id, 5000, NOW);
    expect(result.share.expires).toBe(NOW + 90 * DAY);
    expect(result.capped).toBe(true);
    expect(extendShare(file, share.id, 90, NOW).capped).toBe(false);
  });

  it("revives an expired share, and refuses an unknown one or a bad number", () => {
    expect(extendShare(file, share.id, 1, NOW + 100 * DAY).share.expires).toBe(NOW + 101 * DAY);
    expect(() => extendShare(file, newShareId(), 5, NOW)).toThrow(/no such share/);
    expect(() => extendShare(file, share.id, 0, NOW)).toThrow(/--days/);
  });
});

describe("removeShare and pruneShares", () => {
  it("removes one share", () => {
    const a = add();
    const b = add(a.file, { target: "other" });
    expect(removeShare(b.file, a.share.id).file.shares.map((s) => s.target)).toEqual(["other"]);
    expect(() => removeShare(b.file, newShareId())).toThrow(/no such share/);
  });

  it("prunes the expired, the boundary second included, and keeps the active", () => {
    const a = add(EMPTY_SHARES, { days: 1 });
    const b = add(a.file, { target: "later", days: 5 });
    expect(pruneShares(b.file, NOW + DAY - 1).removed).toEqual([]);
    const pruned = pruneShares(b.file, NOW + DAY);
    expect(pruned.removed.map((s) => s.id)).toEqual([a.share.id]);
    expect(pruned.file.shares.map((s) => s.target)).toEqual(["later"]);
  });
});

describe("the file", () => {
  it("is written atomically with mode 600 in a folder of 700, and leaves no temporary file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-shares-"));
    const path = join(dir, "staging", "shares.json");
    expect(await readShares(path)).toEqual(EMPTY_SHARES);
    const { file, share } = add();
    await writeShares(path, file);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "staging")).mode & 0o777).toBe(0o700);
    await writeShares(path, extendShare(file, share.id, 20, NOW).file);
    expect(readdirSync(join(dir, "staging"))).toEqual(["shares.json"]);
    expect(parseShares(readFileSync(path, "utf8")).shares[0]?.expires).toBe(NOW + 20 * DAY);
    expect(await readShares(path)).toEqual(parseShares(readFileSync(path, "utf8")));
  });

  it("refuses a file in another format instead of reading it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-shares-"));
    const path = join(dir, "shares.json");
    await writeShares(path, EMPTY_SHARES);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path, '{"version":9,"shares":[]}');
    await expect(readShares(path)).rejects.toThrow(/unknown format/);
  });
});

describe("updateShares", () => {
  it("applies the change to the file as it is now, not to an earlier snapshot", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-shares-"));
    const path = join(dir, "shares.json");
    const first = add();
    await writeShares(path, first.file);
    const snapshot = await readShares(path);
    // Another change lands while a (slow) build is running.
    const second = add(first.file, { target: "other" });
    await writeShares(path, second.file);
    await updateShares(path, (file) => ({ file: addShare(file, { kind: "story", target: "late", now: NOW }).file, result: null }));
    const now = await readShares(path);
    expect(now.shares.map((s) => s.target)).toEqual(["summer-2025-06-14", "other", "late"]);
    expect(snapshot.shares).toHaveLength(1);
  });

  it("changes nothing when the change throws", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-shares-"));
    const path = join(dir, "shares.json");
    await writeShares(path, add().file);
    await expect(updateShares(path, (file) => ({ file: removeShare(file, newShareId()).file, result: null }))).rejects.toThrow(/no such share/);
    expect((await readShares(path)).shares).toHaveLength(1);
  });
});
