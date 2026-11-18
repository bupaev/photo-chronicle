import { describe, expect, it } from "vitest";
import { regionsUnreadable } from "./exif-reader.ts";

describe("regionsUnreadable", () => {
  it("is false when there is no RegionInfo or it holds readable regions", () => {
    expect(regionsUnreadable(undefined)).toBe(false);
    expect(regionsUnreadable(null)).toBe(false);
    expect(regionsUnreadable({ AppliedToDimensions: { W: 10, H: 10 } })).toBe(false);
    expect(regionsUnreadable({ RegionList: [{ Name: "Ada", Type: "Face", Area: { X: 0.5 } }] })).toBe(false);
    expect(regionsUnreadable({ RegionList: { Name: "Ada" } })).toBe(false);
  });

  it("is true when RegionInfo is there but is not a list of region records", () => {
    expect(regionsUnreadable("garbage")).toBe(true);
    expect(regionsUnreadable(["a"])).toBe(true);
    expect(regionsUnreadable({ RegionList: ["Ada"] })).toBe(true);
    expect(regionsUnreadable({ RegionList: [{ Name: "Ada" }, 5] })).toBe(true);
  });
});
