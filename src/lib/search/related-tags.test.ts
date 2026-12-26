import { describe, expect, it } from "vitest";
import { relatedTags } from "./related-tags";

describe("relatedTags", () => {
  it("offers the tags of some of the photos, most photos first", () => {
    const photos = [{ tags: ["night", "Street", "park"] }, { tags: ["night", "street"] }, { tags: ["night", "bar"] }];
    expect(relatedTags(photos)).toEqual([
      { tag: "street", count: 2 },
      { tag: "bar", count: 1 },
      { tag: "park", count: 1 },
    ]);
  });

  it("offers nothing when no tag would narrow the list", () => {
    expect(relatedTags([{ tags: ["night"] }, { tags: ["Night"] }])).toEqual([]);
    expect(relatedTags([])).toEqual([]);
  });
});
