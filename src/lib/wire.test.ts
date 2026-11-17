import { describe, expect, it } from "vitest";
import { decodeList } from "./wire";

const positive = (value: unknown): number | null =>
  typeof value === "number" && value > 0 ? value : null;

describe("decodeList", () => {
  it("keeps the good records and drops the bad ones", () => {
    expect(decodeList([1, "x", 2, -3], positive, "numbers")).toEqual([1, 2]);
  });

  it("accepts an empty list", () => {
    expect(decodeList([], positive, "numbers")).toEqual([]);
  });

  it("rejects what is not a list", () => {
    expect(() => decodeList({}, positive, "numbers")).toThrow(/numbers/);
  });

  it("rejects a list of which nothing decodes", () => {
    expect(() => decodeList(["a", "b"], positive, "numbers")).toThrow(/none of the 2/);
  });
});
