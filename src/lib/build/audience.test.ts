import { describe, expect, it } from "vitest";
import { resolveAudience } from "./audience";

describe("resolveAudience", () => {
  it("is public unless told otherwise", () => {
    for (const dev of [true, false]) {
      expect(resolveAudience(undefined, dev)).toBe("public");
      expect(resolveAudience("", dev)).toBe("public");
      expect(resolveAudience(" Public ", dev)).toBe("public");
    }
  });

  it("allows the full audience in the dev server only", () => {
    expect(resolveAudience("full", true)).toBe("full");
    expect(resolveAudience("FULL", true)).toBe("full");
    expect(() => resolveAudience("full", false)).toThrow(/only for "astro dev"/);
  });

  it("refuses every other value, in dev and in a build", () => {
    for (const dev of [true, false]) {
      expect(() => resolveAudience("private", dev)).toThrow(/must be/);
      expect(() => resolveAudience("1", dev)).toThrow(/must be/);
    }
  });
});
