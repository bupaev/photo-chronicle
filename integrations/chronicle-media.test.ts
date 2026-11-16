import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveMediaFile } from "./chronicle-media";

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
