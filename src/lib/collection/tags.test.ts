import { describe, expect, it } from "vitest";
import { collectTags } from "./tags";

const photo = (id: string, tags: string[], coverTags?: string[]) => ({ id, tags, coverTags });

describe("collectTags", () => {
  it("lists each tag once, by name, with its photos in order", () => {
    const tags = collectTags([photo("c", ["street", "Berlin"]), photo("b", ["Street"]), photo("a", ["berlin"])]);
    expect(tags.map(({ id, key, name, photos }) => [id, key, name, photos.map((p) => p.id)])).toEqual([
      ["berlin", "berlin", "Berlin", ["c", "a"]],
      ["street", "street", "street", ["c", "b"]],
    ]);
  });

  it("takes the marked photo as the cover, the newest when several are, else the newest photo", () => {
    const [sea, street] = collectTags([
      photo("d", ["street", "sea"]),
      photo("c", ["street"], ["street"]),
      photo("b", ["Street"], ["Street"]),
    ]);
    expect(street?.cover.id).toBe("c");
    expect(sea?.cover.id).toBe("d");
  });

  it("gives every tag an address of its own", () => {
    const tags = collectTags([photo("a", ["café", "cafe", "Тихий вечер", "日本", "東京"])]);
    expect(new Set(tags.map((tag) => tag.id))).toEqual(new Set(["cafe", "cafe-2", "tikhiy-vecher", "tag", "tag-2"]));
  });

  it("is empty without tags", () => {
    expect(collectTags([photo("a", [])])).toEqual([]);
  });
});
