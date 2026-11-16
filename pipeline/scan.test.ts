import { describe, expect, it } from "vitest";
import { classifyFile, findDuplicateAlbumIds, findDuplicateIds } from "./scan.ts";
import type { AlbumFolder, SourcePhoto } from "./scan.ts";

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
    const folder = (dirName: string): AlbumFolder => ({
      id: "berlin-2026-09-10",
      dirName,
      title: "Berlin",
      date: "2026-09-10",
    });
    expect(
      findDuplicateAlbumIds([folder("20260910 - Berlin"), folder("2026-09-10 Berlin")]),
    ).toHaveLength(1);
  });
});
