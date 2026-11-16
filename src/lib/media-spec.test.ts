import { describe, expect, it } from "vitest";
import {
  AVIF_LONG_EDGES,
  COVER_SRC_EDGE,
  GRID_FALLBACK_EDGE,
  GRID_MAX_EDGE,
  JPEG_LONG_EDGE,
  PHOTO_MAX_EDGE,
  THUMBNAIL_EDGE,
  ZOOM_EDGE,
  gridEdges,
  photoPageEdges,
  variantPath,
} from "./media-spec";

describe("media spec", () => {
  it("pins the variant sizes that existing media files were named with", () => {
    expect([...AVIF_LONG_EDGES]).toEqual([400, 800, 1600, 2560, 4096]);
    expect(JPEG_LONG_EDGE).toBe(2048);
  });

  it("names the roles", () => {
    expect([THUMBNAIL_EDGE, GRID_FALLBACK_EDGE, GRID_MAX_EDGE]).toEqual([400, 800, 1600]);
    expect([COVER_SRC_EDGE, PHOTO_MAX_EDGE, ZOOM_EDGE]).toEqual([1600, 2560, 4096]);
  });

  it("limits grid and photo page edges", () => {
    expect(gridEdges(4096, 2731)).toEqual([400, 800, 1600]);
    expect(photoPageEdges(4096, 2731)).toEqual([400, 800, 1600, 2560]);
    expect(photoPageEdges(300, 200)).toEqual([300]);
  });

  it("writes media paths", () => {
    expect(variantPath("2026", "a", 2048, "abcd1234", "jpg")).toBe("2026/a.w2048.abcd1234.jpg");
  });
});
