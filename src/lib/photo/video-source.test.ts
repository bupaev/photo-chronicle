import { describe, expect, it } from "vitest";
import { primarySource } from "./video-source";

describe("primarySource", () => {
  const source = (path: string) => ({
    path,
    type: "video/mp4" as const,
    codec: "avc1" as const,
    width: 1920,
    height: 1080,
    bytes: 1,
  });

  it("takes the first source", () => {
    expect(primarySource({ sources: [source("a.mp4"), source("b.mp4")] }).path).toBe("a.mp4");
  });

  it("refuses a video without sources", () => {
    expect(() => primarySource({ sources: [] })).toThrow();
  });
});
