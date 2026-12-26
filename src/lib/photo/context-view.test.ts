import { describe, expect, it } from "vitest";
import { contextView } from "./context-view";
import type { GridItem } from "@/lib/grid/item";

const items: GridItem[] = Array.from({ length: 12 }, (_, index) => ({
  id: `p${index}`,
  width: 3000,
  height: 2000,
  color: "112233",
  hash8: "abcdef12",
  takenAt: "2026-01-01T00:00:00",
  alt: `Photo ${index}`,
}));
const album = { kind: "album", id: "club" } as const;
const sequence = { title: "Club", items };

describe("contextView", () => {
  it("has the label, the links and the filmstrip of the photo's place", () => {
    const view = contextView(album, sequence, "p4")?.view;
    expect(view?.label).toBe("Club · 5 / 12");
    expect(view?.back.href).toBe("/album/club/");
    expect(view?.previous?.href).toBe("/photo/p3/?in=album:club");
    expect(view?.next?.href).toBe("/photo/p5/?in=album:club");
    expect(view?.strip.html).toContain('aria-current="page"');
  });

  it("is null for a photo outside the context", () => {
    expect(contextView(album, sequence, "other")).toBeNull();
  });
});
