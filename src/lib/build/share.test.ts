import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_SHARES, serializeShares, sharePath } from "@/lib/shares";
import { loadShare } from "./share";

const ID = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";
const NOW = 1_800_000_000;

function store(shares: object[]): { SHARES: string; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(join(tmpdir(), "chronicle-share-build-"));
  const file = join(dir, "shares.json");
  writeFileSync(file, serializeShares({ ...EMPTY_SHARES, shares: shares as never }));
  return { SHARES: file, env: { CHRONICLE_SHARE_ID: ID, CHRONICLE_SHARES_FILE: file } };
}

const record = (over: object = {}) => ({
  id: ID, kind: "album", target: "a-1", path: sharePath("album", "a-1"), created: NOW - 100, expires: NOW + 1000, ...over,
});

describe("loadShare", () => {
  it("returns the record of an active share", () => {
    expect(loadShare(store([record()]).env, NOW)).toMatchObject({ kind: "album", target: "a-1" });
  });

  it("fails for an unknown or expired share (the boundary second included), without saying the id", () => {
    const cases: [string, ReturnType<typeof store>, number][] = [
      ["unknown", store([record({ id: "x".repeat(21) + "Q" })]), NOW],
      ["empty store", store([]), NOW],
      ["expired", store([record()]), NOW + 1000],
      ["long expired", store([record()]), NOW + 5000],
    ];
    for (const [why, { env }, now] of cases) {
      expect(() => loadShare(env, now), why).toThrow();
      try {
        loadShare(env, now);
      } catch (error) {
        expect(String(error), why).not.toContain(ID);
      }
    }
  });

  it("fails for a missing id, a malformed id, a missing store or a malformed one", () => {
    const { SHARES } = store([record()]);
    expect(() => loadShare({ CHRONICLE_SHARES_FILE: SHARES }, NOW)).toThrow(/not a share id/);
    expect(() => loadShare({ CHRONICLE_SHARE_ID: "short", CHRONICLE_SHARES_FILE: SHARES }, NOW)).toThrow(/not a share id/);
    expect(() => loadShare({ CHRONICLE_SHARE_ID: ID, CHRONICLE_SHARES_FILE: join(SHARES, "..", "none.json") }, NOW)).toThrow(/cannot be read/);
    writeFileSync(SHARES, "{}");
    expect(() => loadShare({ CHRONICLE_SHARE_ID: ID, CHRONICLE_SHARES_FILE: SHARES }, NOW)).toThrow(/unknown format/);
  });
});
