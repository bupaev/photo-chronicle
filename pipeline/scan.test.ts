import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyFile,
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

  it("flags everything else as unsupported", () => {
    expect(classifyFile("a.png")).toBe("unsupported");
    expect(classifyFile("clip.mov")).toBe("unsupported");
    expect(classifyFile("noext")).toBe("unsupported");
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
});
