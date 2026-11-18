import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_SHARES, serializeShares, sharePath } from "@/lib/shares";
import { formatDate } from "@/lib/dates";
import { assertNoUnlistedSlugs, loadShare, shareNoticeFor, unlistedSlugsOf } from "./share";
import type { ChronicleIndex } from "@/lib/schema";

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

describe("shareNoticeFor", () => {
  afterEach(() => vi.unstubAllEnvs());

  function inShareBuild(expires: number): void {
    const { SHARES } = store([record({ created: expires - 1000, expires, target: "a-1" })]);
    vi.stubEnv("CHRONICLE_AUDIENCE", "share");
    vi.stubEnv("CHRONICLE_SHARE_ID", ID);
    vi.stubEnv("CHRONICLE_SHARES_FILE", SHARES);
    vi.stubEnv("CHRONICLE_DIST_DIR", `dist-shares/${ID}/site`);
  }

  it("names the day the share ends, on the shared item's page only, in a share build only", () => {
    const expires = Math.floor(Date.now() / 1000) + 3 * 86_400;
    inShareBuild(expires);
    const day = new Date(expires * 1000);
    const local = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}T00:00`;
    expect(shareNoticeFor("/album/a-1/", false)).toEqual({ until: formatDate(local) });
    expect(shareNoticeFor("/album/a%2D1/", false)).toEqual({ until: formatDate(local) });
    // Nowhere else: another page, the album's photo, a look-alike, the dev server.
    for (const path of ["/", "/albums/", "/album/other/", "/photo/p-1/", "/album/a-1/x/", "/album/a-1"]) {
      expect(shareNoticeFor(path, false), path).toBeUndefined();
    }
    expect(shareNoticeFor("/album/a-1/", true)).toBeUndefined();
    vi.stubEnv("CHRONICLE_AUDIENCE", "public");
    expect(shareNoticeFor("/album/a-1/", false)).toBeUndefined();
  });
});

describe("assertNoUnlistedSlugs", () => {
  const SLUG = "Sx3_q-Zk0AbCdEfGhIjKlM";
  const build = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "chronicle-share-site-"));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  };

  it("passes a build without an unlisted address, and fails on one in a page, a data file or a name, without naming it", async () => {
    await expect(assertNoUnlistedSlugs(build({ "index.html": "<p>x</p>", "data/search.json": "[]" }), [SLUG])).resolves.toBeUndefined();
    for (const files of [
      { "album/x/index.html": `<img src="/media/u/${SLUG}/2026/a.avif">` },
      { "data/timeline/2026.json": `[["a","u/${SLUG}/"]]` },
      { [`u/${SLUG}/index.html`]: "x" },
    ]) {
      const error = await assertNoUnlistedSlugs(build(files), [SLUG]).catch((e: unknown) => String(e));
      expect(error).toMatch(/address of an unlisted section in 1 file/);
      expect(error).not.toContain(SLUG);
    }
  });

  it("knows the slugs of the sections and of the photos' media", () => {
    const index = {
      albums: [{ unlistedSlug: SLUG }],
      stories: [],
      photos: [{ variants: { jpeg: { path: `u/${"T".repeat(22)}/2026/a.w1.abcd1234.jpg` } } }, { variants: { jpeg: { path: "2026/b.w1.abcd1234.jpg" } } }],
    } as unknown as ChronicleIndex;
    expect(unlistedSlugsOf(index).sort()).toEqual([SLUG, "T".repeat(22)].sort());
  });
});
