import { describe, expect, it } from "vitest";
import { truncate } from "./text";

describe("truncate", () => {
  it("cuts at a word boundary", () => {
    expect(truncate("one two three", 100)).toBe("one two three");
    expect(truncate("one two three", 9)).toBe("one two…");
  });
});
