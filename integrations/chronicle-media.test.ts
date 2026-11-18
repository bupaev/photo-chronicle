import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createMediaHandler, parseRange, publicOnly, realInside, resolveMediaFile } from "./chronicle-media";

const root = resolve("/srv/media");

describe("resolveMediaFile", () => {
  it("maps request paths inside the root", () => {
    expect(resolveMediaFile(root, "/2026/a.avif")).toBe("/srv/media/2026/a.avif");
    expect(resolveMediaFile(root, "/2026/a.avif?x=1")).toBe("/srv/media/2026/a.avif");
  });

  it("rejects traversal and malformed paths", () => {
    expect(resolveMediaFile(root, "/../index.json")).toBeNull();
    expect(resolveMediaFile(root, "/%2e%2e/index.json")).toBeNull();
    expect(resolveMediaFile(root, "/2026/../../x")).toBeNull();
    expect(resolveMediaFile(root, "/a%00.avif")).toBeNull();
    expect(resolveMediaFile(root, "/a\\..\\b")).toBeNull();
    expect(resolveMediaFile(root, "/%E0%A4%A")).toBeNull();
  });
});

describe("realInside", () => {
  it("follows links, and refuses one that leaves the root", async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "chronicle-media-")));
    const media = join(base, "media");
    mkdirSync(join(media, "2026"), { recursive: true });
    mkdirSync(join(base, "outside"));
    writeFileSync(join(media, "2026", "a.avif"), "x");
    writeFileSync(join(base, "outside", "secret.avif"), "x");
    writeFileSync(join(base, "index.json"), "{}");
    symlinkSync(join(base, "outside", "secret.avif"), join(media, "2026", "link.avif"));
    symlinkSync(join(base, "outside"), join(media, "dir"));
    symlinkSync(join(media, "2026", "a.avif"), join(media, "inside.avif"));
    expect(await realInside(media, join(media, "2026", "a.avif"))).toBe(true);
    expect(await realInside(media, join(media, "inside.avif"))).toBe(true);
    expect(await realInside(media, join(media, "2026", "link.avif"))).toBe(false);
    expect(await realInside(media, join(media, "dir", "secret.avif"))).toBe(false);
    expect(await realInside(media, join(media, "missing.avif"))).toBe(false);
    expect(await realInside(media, media)).toBe(false);
  });
});

describe("parseRange", () => {
  it("answers a single range, with the end clamped to the file", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ kind: "partial", start: 0, end: 1 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ kind: "partial", start: 10, end: 19 });
    expect(parseRange("bytes=90-", 100)).toEqual({ kind: "partial", start: 90, end: 99 });
    expect(parseRange("bytes=90-5000", 100)).toEqual({ kind: "partial", start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ kind: "partial", start: 90, end: 99 });
    expect(parseRange("bytes=-500", 100)).toEqual({ kind: "partial", start: 0, end: 99 });
  });

  it("cannot satisfy a start past the end", () => {
    expect(parseRange("bytes=100-", 100)).toEqual({ kind: "unsatisfiable" });
    expect(parseRange("bytes=500-600", 100)).toEqual({ kind: "unsatisfiable" });
    expect(parseRange("bytes=-0", 100)).toEqual({ kind: "unsatisfiable" });
  });

  it("answers the whole file to anything it does not understand", () => {
    for (const header of [undefined, "", "bytes=0-1,5-6", "items=0-1", "bytes=a-b", "bytes=5-2", "bytes=-", "0-1"]) {
      expect(parseRange(header, 100)).toEqual({ kind: "full" });
    }
  });
});

describe("the media handler serves video with ranges", () => {
  async function withServer(run: (url: string) => Promise<void>): Promise<void> {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "chronicle-media-")));
    const media = join(base, "media");
    mkdirSync(join(media, "2026"), { recursive: true });
    writeFileSync(join(media, "2026", "a.video.aaaaaaaa.mp4"), "0123456789");
    const handler = createMediaHandler(publicOnly(media));
    const server = createServer((req, res) => handler(req, res, () => res.end("next")));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/2026/a.video.aaaaaaaa.mp4`);
    } finally {
      server.close();
    }
  }

  it("sends video/mp4, a partial body with Content-Range, and 416 past the end", async () => {
    await withServer(async (url) => {
      const full = await fetch(url);
      expect([full.status, full.headers.get("content-type"), full.headers.get("accept-ranges")]).toEqual([200, "video/mp4", "bytes"]);
      expect(await full.text()).toBe("0123456789");

      const middle = await fetch(url, { headers: { Range: "bytes=2-4" } });
      expect([middle.status, middle.headers.get("content-range"), middle.headers.get("content-length")]).toEqual([206, "bytes 2-4/10", "3"]);
      expect(await middle.text()).toBe("234");

      const suffix = await fetch(url, { headers: { Range: "bytes=-3" } });
      expect(await suffix.text()).toBe("789");
      const open = await fetch(url, { headers: { Range: "bytes=8-" } });
      expect(await open.text()).toBe("89");

      const past = await fetch(url, { headers: { Range: "bytes=10-" } });
      expect([past.status, past.headers.get("content-range")]).toEqual([416, "bytes */10"]);
      await past.text();

      const head = await fetch(url, { method: "HEAD", headers: { Range: "bytes=0-1" } });
      expect([head.status, head.headers.get("content-range")]).toEqual([206, "bytes 0-1/10"]);

      const several = await fetch(url, { headers: { Range: "bytes=0-1,4-5" } });
      expect(several.status).toBe(200);
      await several.text();
      const ifRange = await fetch(url, { headers: { Range: "bytes=0-1", "If-Range": '"x"' } });
      expect(ifRange.status).toBe(200);
      await ifRange.text();
    });
  });
});
