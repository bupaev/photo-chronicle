import { describe, expect, it } from "vitest";
import { sheetCloses } from "./sheet";

describe("sheetCloses", () => {
  it.each([
    ["a slow drag past the middle", { offset: 320, velocity: 0 }, true],
    ["a slow drag short of it", { offset: 280, velocity: 0 }, false],
    ["a short flick down", { offset: 60, velocity: 1 }, true],
    ["a long drag flicked back up", { offset: 400, velocity: -1 }, false],
    ["no drag at all", { offset: 0, velocity: 2 }, false],
  ])("%s", (_name, release, closes) => {
    expect(sheetCloses({ ...release, height: 600 })).toBe(closes);
  });
});
