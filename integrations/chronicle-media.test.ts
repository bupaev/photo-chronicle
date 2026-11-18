import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { realInside, resolveMediaFile } from "./chronicle-media";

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
