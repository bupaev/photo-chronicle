import { describe, expect, it } from "vitest";
import { listStep, stepIndex, type ListKey } from "./listbox";

const press = (key: string, modifiers: Partial<ListKey> = {}): ListKey => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("listStep", () => {
  it.each([
    ["ArrowDown", 1],
    ["ArrowUp", -1],
    ["PageDown", 10],
    ["PageUp", -10],
    ["ArrowLeft", null],
    ["Home", null],
    ["n", null],
  ])("%s moves by %s", (key, step) => {
    expect(listStep(press(key), true)).toBe(step);
  });

  it("knows Control N and P on Apple platforms only", () => {
    expect(listStep(press("n", { ctrlKey: true }), true)).toBe(1);
    expect(listStep(press("p", { ctrlKey: true }), true)).toBe(-1);
    expect(listStep(press("n", { ctrlKey: true }), false)).toBeNull();
    expect(listStep(press("n", { ctrlKey: true, shiftKey: true }), true)).toBeNull();
  });

  it("leaves the arrows with a modifier to the text field", () => {
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"] as const) {
      expect(listStep(press("ArrowDown", { [modifier]: true }), true)).toBeNull();
    }
  });
});

describe("stepIndex", () => {
  it.each([
    ["down", 5, 1, 1, 2],
    ["down from the last, to the first", 5, 4, 1, 0],
    ["up from the first, to the last", 5, 0, -1, 4],
    ["a page down, not past the end", 5, 2, 10, 4],
    ["a page up, not past the start", 25, 7, -10, 0],
    ["down from no row", 5, -1, 1, 0],
    ["up from no row", 5, -1, -1, 4],
    ["in a list of one", 1, 0, 1, 0],
    ["in an empty list", 0, -1, 1, -1],
  ])("%s", (_name, count, current, step, expected) => {
    expect(stepIndex(count, current, step)).toBe(expected);
  });
});
