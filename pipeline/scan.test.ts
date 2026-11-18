import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyFile,
  isLivePhotoCompanion,
  findDuplicateAlbumIds,
  findDuplicateIds,
  scanContentRoot,
} from "./scan.ts";
import type { SourcePhoto } from "./scan.ts";

const photo = (id: string, file: string): SourcePhoto => ({
  id,
  file,
  absolutePath: `/root/${file}`,
  fileName: file,
  dirName: null,
});

describe("classifyFile", () => {
  it("recognises photos case-insensitively", () => {
    expect(classifyFile("a.jpg")).toBe("photo");
    expect(classifyFile("a.JPEG")).toBe("photo");
    expect(classifyFile("a.Jpg")).toBe("photo");
  });

  it("ignores markdown and dotfiles silently", () => {
    expect(classifyFile("album.md")).toBe("ignored");
    expect(classifyFile("Story.MD")).toBe("ignored");
    expect(classifyFile(".DS_Store")).toBe("ignored");
    expect(classifyFile(".hidden.jpg")).toBe("ignored");
  });

  it("recognises videos by extension, case-insensitively", () => {
    expect(classifyFile("a.mp4")).toBe("video");
    expect(classifyFile("a.MOV")).toBe("video");
    expect(classifyFile("a.m4v")).toBe("video");
    expect(classifyFile(".hidden.mp4")).toBe("ignored");
  });

  it("flags everything else as unsupported", () => {
    expect(classifyFile("a.png")).toBe("unsupported");
    expect(classifyFile("clip.avi")).toBe("unsupported");
    expect(classifyFile("noext")).toBe("unsupported");
  });
});

describe("Live Photo companions", () => {
  it("is a .mov with the stem of an image in the same folder, case ignored", () => {
    expect(isLivePhotoCompanion("IMG_1.MOV", ["IMG_1.jpg", "IMG_1.MOV"])).toBe(true);
    expect(isLivePhotoCompanion("img_1.mov", ["IMG_1.HEIC"])).toBe(true);
  });

  it("is not a .mp4, a .mov without a still, or a clip next to a dotfile", () => {
    expect(isLivePhotoCompanion("IMG_1.mp4", ["IMG_1.jpg"])).toBe(false);
    expect(isLivePhotoCompanion("IMG_2.mov", ["IMG_1.jpg"])).toBe(false);
    expect(isLivePhotoCompanion("IMG_1.mov", [".IMG_1.jpg"])).toBe(false);
  });
});

describe("duplicates", () => {
  it("lists every path sharing an id", () => {
    const duplicates = findDuplicateIds([
      photo("a", "x/a.jpg"),
      photo("b", "x/b.jpg"),
      photo("a", "y/A.JPG"),
    ]);
    expect(duplicates).toEqual([{ id: "a", files: ["x/a.jpg", "y/A.JPG"] }]);
  });

  it("returns nothing for unique ids", () => {
    expect(findDuplicateIds([photo("a", "a.jpg"), photo("b", "b.jpg")])).toEqual([]);
  });

  it("detects album id collisions", () => {
    const entry = (dirName: string) => ({ id: "berlin-2026-09-10", dirName });
    expect(
      findDuplicateAlbumIds([entry("20260910 - Berlin"), entry("2026-09-10 Berlin")]),
    ).toHaveLength(1);
  });
});

describe("scanContentRoot", () => {
  async function withRoot(run: (root: string) => Promise<void>): Promise<void> {
    const root = await mkdtemp(join(tmpdir(), "chronicle-scan-"));
    try {
      await run(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  it("finds a photo in a folder that is not a valid album name where it really is", async () => {
    await withRoot(async (root) => {
      await mkdir(join(root, "misc"));
      await mkdir(join(root, "20260910 - Berlin"));
      await writeFile(join(root, "misc", "a.jpg"), "x");
      await writeFile(join(root, "20260910 - Berlin", "b.jpg"), "x");
      await writeFile(join(root, "c.jpg"), "x");
      const { photos, warnings } = await scanContentRoot(root);
      const byId = Object.fromEntries(photos.map((entry) => [entry.id, entry]));
      expect(byId["a"]).toMatchObject({
        file: "misc/a.jpg",
        absolutePath: join(root, "misc", "a.jpg"),
        dirName: null,
      });
      expect(byId["b"]).toMatchObject({
        file: "20260910 - Berlin/b.jpg",
        absolutePath: join(root, "20260910 - Berlin", "b.jpg"),
        dirName: "20260910 - Berlin",
      });
      expect(byId["c"]).toMatchObject({ file: "c.jpg", dirName: null });
      expect(warnings.some((warning) => warning.startsWith("misc:"))).toBe(true);
    });
  });

  it("lists videos, and skips a Live Photo companion with an info line", async () => {
    await withRoot(async (root) => {
      await mkdir(join(root, "20260910 - Berlin"));
      const dir = join(root, "20260910 - Berlin");
      await writeFile(join(dir, "clip.mp4"), "x");
      await writeFile(join(dir, "still.jpg"), "x");
      await writeFile(join(dir, "still.mov"), "x");
      await writeFile(join(dir, "other.mov"), "x");
      const { photos, videos, infos, warnings } = await scanContentRoot(root);
      expect(photos.map((entry) => entry.id)).toEqual(["still"]);
      expect(videos.map((entry) => entry.id)).toEqual(["clip", "other"]);
      expect(videos[0]).toMatchObject({
        file: "20260910 - Berlin/clip.mp4",
        dirName: "20260910 - Berlin",
      });
      expect(infos).toEqual(["20260910 - Berlin/still.mov: Live Photo companion clip, skipped"]);
      expect(warnings).toEqual([]);
    });
  });
});
