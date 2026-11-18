import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMoves, relocatedPath } from "./photo-step.ts";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "chronicle-moves-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const put = async (path: string) => {
  await mkdir(join(root, path, ".."), { recursive: true });
  await writeFile(join(root, path), "x");
};
const exists = (path: string) => stat(join(root, path)).then(() => true, () => false);

describe("relocatedPath", () => {
  it("changes the audience prefix and the year, keeping the file name", () => {
    expect(relocatedPath("2026/a.video.aaaaaaaa.mp4", { prefix: "private/", year: "2025" })).toBe("private/2025/a.video.aaaaaaaa.mp4");
    expect(relocatedPath("private/2026/a.sprite.aaaaaaaa.jpg", { prefix: "", year: "2026" })).toBe("2026/a.sprite.aaaaaaaa.jpg");
  });
});

describe("applyMoves", () => {
  it("moves every file of a set, into the private root with the owner's mode", async () => {
    await put("media/2026/a.video.aaaaaaaa.mp4");
    await put("media/2026/a.sprite.aaaaaaaa.jpg");
    await applyMoves(root, [
      { from: "media/2026/a.video.aaaaaaaa.mp4", to: "media-private/2026/a.video.aaaaaaaa.mp4" },
      { from: "media/2026/a.sprite.aaaaaaaa.jpg", to: "media-private/2026/a.sprite.aaaaaaaa.jpg" },
    ]);
    expect(await exists("media-private/2026/a.video.aaaaaaaa.mp4")).toBe(true);
    expect(await exists("media/2026/a.sprite.aaaaaaaa.jpg")).toBe(false);
    expect((await stat(join(root, "media-private/2026/a.video.aaaaaaaa.mp4"))).mode & 0o777).toBe(0o600);
  });

  it("moves nothing when one file of the set is missing", async () => {
    await put("media/2026/a.video.aaaaaaaa.mp4");
    await expect(
      applyMoves(root, [
        { from: "media/2026/a.video.aaaaaaaa.mp4", to: "media-private/2026/a.video.aaaaaaaa.mp4" },
        { from: "media/2026/a.sprite.aaaaaaaa.jpg", to: "media-private/2026/a.sprite.aaaaaaaa.jpg" },
      ]),
    ).rejects.toThrow(/missing.*a\.sprite\.aaaaaaaa\.jpg/);
    expect(await exists("media/2026/a.video.aaaaaaaa.mp4")).toBe(true);
    expect(await exists("media-private/2026/a.video.aaaaaaaa.mp4")).toBe(false);
  });

  it("finishes a move that was interrupted halfway", async () => {
    await put("media-private/2026/a.video.aaaaaaaa.mp4"); // already moved
    await put("media/2026/a.sprite.aaaaaaaa.jpg"); // not yet
    await applyMoves(root, [
      { from: "media/2026/a.video.aaaaaaaa.mp4", to: "media-private/2026/a.video.aaaaaaaa.mp4" },
      { from: "media/2026/a.sprite.aaaaaaaa.jpg", to: "media-private/2026/a.sprite.aaaaaaaa.jpg" },
    ]);
    expect(await exists("media-private/2026/a.sprite.aaaaaaaa.jpg")).toBe(true);
    expect(await exists("media/2026/a.sprite.aaaaaaaa.jpg")).toBe(false);
  });
});
