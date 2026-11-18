import { describe, expect, it } from "vitest";
import { assertSameOriginMedia, isCrossOriginBase } from "./media-origin";

describe("media origin", () => {
  it("knows another origin when it sees one", () => {
    for (const base of ["https://cdn.example.com/media", "http://x/y", "//cdn.example.com/media", " HTTPS://X"]) {
      expect(isCrossOriginBase(base), base).toBe(true);
    }
    for (const base of ["/media", "media", "/a/b", ""]) expect(isCrossOriginBase(base), base).toBe(false);
  });

  it("fails a build with protected media and another origin, and only that", () => {
    expect(() => assertSameOriginMedia("https://cdn.example.com/media", true)).toThrow(/same origin/);
    expect(() => assertSameOriginMedia("https://cdn.example.com/media", false)).not.toThrow();
    expect(() => assertSameOriginMedia("/media", true)).not.toThrow();
  });
});
