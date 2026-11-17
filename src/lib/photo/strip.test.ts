import { describe, expect, it } from "vitest";
import { stripPage, stripWindow } from "./strip";

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("stripPage", () => {
  it("shows all of a short sequence, the same on every photo", () => {
    for (let current = 0; current < 4; current++) {
      const page = stripPage(4, current, 7);
      expect(page.start).toBe(0);
      expect(page.indices).toEqual([0, 1, 2, 3]);
      expect(page.currentSlot).toBe(current);
    }
  });

  it("shows exactly the sequence when it is as long as the capacity", () => {
    for (let current = 0; current < 7; current++) {
      expect(stripPage(7, current, 7).indices).toEqual(range(0, 6));
      expect(stripPage(7, current, 7).currentSlot).toBe(current);
    }
  });

  it("pages a long sequence by multiples of the capacity", () => {
    // First page.
    expect(stripPage(20, 0, 7)).toEqual({
      start: 0,
      indices: range(0, 6),
      currentSlot: 0,
    });
    expect(stripPage(20, 6, 7)).toEqual({
      start: 0,
      indices: range(0, 6),
      currentSlot: 6,
    });
    // Middle page: the outline starts on its first slot.
    expect(stripPage(20, 7, 7)).toEqual({
      start: 7,
      indices: range(7, 13),
      currentSlot: 0,
    });
    expect(stripPage(20, 10, 7).indices).toEqual(range(7, 13));
    expect(stripPage(20, 13, 7).currentSlot).toBe(6);
  });

  it("fills the final page backwards from the last photo", () => {
    // 20 = 2 * 7 + 6: the third page would hold 14..19 only, so it starts at 13.
    expect(stripPage(20, 14, 7)).toEqual({
      start: 13,
      indices: range(13, 19),
      currentSlot: 1,
    });
    expect(stripPage(20, 19, 7)).toEqual({
      start: 13,
      indices: range(13, 19),
      currentSlot: 6,
    });
    // 14 is the first of its page but the strip is full, so 13 comes first.
    expect(stripPage(10, 7, 7).indices).toEqual(range(3, 9));
    expect(stripPage(10, 3, 7).indices).toEqual(range(0, 6));
  });

  it("steps back over a page border with the outline on the last slot", () => {
    const before = stripPage(56, 13, 7);
    expect(before.indices).toEqual(range(7, 13));
    expect(before.currentSlot).toBe(6);
    expect(stripPage(56, 14, 7)).toEqual({
      start: 14,
      indices: range(14, 20),
      currentSlot: 0,
    });
  });

  it("wraps from the last photo to the first page with the outline on slot 1", () => {
    const last = stripPage(56, 55, 7);
    expect(last.indices).toEqual(range(49, 55));
    expect(last.currentSlot).toBe(6);
    const first = stripPage(56, 0, 7);
    expect(first.indices).toEqual(range(0, 6));
    expect(first.currentSlot).toBe(0);
  });

  it("depends on the capacity", () => {
    expect(stripPage(12, 6, 7)).toEqual({
      start: 0,
      indices: range(0, 6),
      currentSlot: 6,
    });
    expect(stripPage(12, 6, 5)).toEqual({
      start: 5,
      indices: range(5, 9),
      currentSlot: 1,
    });
    expect(stripPage(12, 11, 5)).toEqual({
      start: 7,
      indices: range(7, 11),
      currentSlot: 4,
    });
    expect(stripPage(4, 2, 5).indices).toEqual(range(0, 3));
  });

  it("never repeats a photo and always contains the current one", () => {
    for (const length of [1, 2, 5, 7, 8, 13, 14, 15, 56]) {
      for (const capacity of [5, 7]) {
        for (let current = 0; current < length; current++) {
          const { indices, currentSlot } = stripPage(length, current, capacity);
          expect(new Set(indices).size).toBe(indices.length);
          expect(indices).toHaveLength(Math.min(length, capacity));
          expect(indices[currentSlot]).toBe(current);
        }
      }
    }
  });

  it("is empty for an index outside the sequence", () => {
    expect(stripPage(0, 0, 7)).toEqual({ start: 0, indices: [], currentSlot: -1 });
    expect(stripPage(5, 5, 7).indices).toEqual([]);
    expect(stripPage(5, -1, 7).currentSlot).toBe(-1);
  });
});

describe("stripWindow", () => {
  it("marks the current item of the page", () => {
    const items = ["a", "b", "c", "d"];
    expect(stripWindow(items, 2, 3)).toEqual([
      { item: "a", current: false },
      { item: "b", current: false },
      { item: "c", current: true },
    ]);
    expect(stripWindow(items, 3, 3).map((entry) => entry.item)).toEqual(["b", "c", "d"]);
  });
});
