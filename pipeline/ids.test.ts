import { describe, expect, it } from "vitest";
import { albumId, photoIdFromFileName } from "./ids.ts";

describe("photoIdFromFileName", () => {
  it("lowercases and strips the extension", () => {
    expect(photoIdFromFileName("20260910-DSC00012.jpg")).toBe("20260910-dsc00012");
    expect(photoIdFromFileName("20260204-DSC00275-Edit-Edit.JPEG")).toBe(
      "20260204-dsc00275-edit-edit",
    );
  });

  it("keeps dots inside the name", () => {
    expect(photoIdFromFileName("a.b.jpg")).toBe("a.b");
  });
});

describe("albumId", () => {
  it("combines slug and date", () => {
    expect(albumId("Rain in Lisbon", "2026-09-10")).toBe("rain-in-lisbon-2026-09-10");
  });

  it("falls back to a generic slug", () => {
    expect(albumId("日本", "2026-01-02")).toBe("album-2026-01-02");
  });
});
