import { describe, expect, it } from "vitest";
import { createRegistry } from "./people.ts";
import { NO_FACTS } from "./photo-metadata.ts";
import type { PhotoFacts } from "./photo-metadata.ts";
import { resolveVisibility, strictest, unlistedSlug } from "./visibility.ts";

const registry = createRegistry([
  { id: "ada", name: "Ada Testova", public: true },
  { id: "boris", name: "Boris Primerov", public: false },
]);
const facts = (partial: Partial<PhotoFacts>): PhotoFacts => ({ ...NO_FACTS, ...partial });

describe("resolveVisibility", () => {
  it("is public when nothing says otherwise", () => {
    expect(resolveVisibility(NO_FACTS, registry, undefined)).toEqual({
      visibility: "public",
      reasons: [],
      people: [],
    });
  });

  it("keeps a photo of an allowed person public and still records the person", () => {
    const resolved = resolveVisibility(facts({ names: ["ada testova"] }), registry, undefined);
    expect(resolved.visibility).toBe("public");
    expect(resolved.people).toEqual(["ada"]);
  });

  it("makes a photo private for the keyword or a person who is not allowed", () => {
    expect(resolveVisibility(facts({ privateKeyword: true }), registry, undefined)).toMatchObject({
      visibility: "private",
      reasons: ["keyword"],
    });
    expect(
      resolveVisibility(facts({ names: ["Ada Testova", "Boris Primerov"] }), registry, undefined),
    ).toMatchObject({ visibility: "private", reasons: ["person:boris"], people: ["ada", "boris"] });
    expect(resolveVisibility(facts({ names: ["Stranger Name"] }), registry, undefined)).toMatchObject({
      visibility: "private",
      reasons: ["person:stranger-name"],
    });
    // A face without a name does not decide anything: only named people do.
    expect(
      resolveVisibility(facts({ faces: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }] }), registry, undefined),
    ).toMatchObject({ visibility: "public", reasons: [] });
  });

  it("takes the strictest of its own rule and its folder's", () => {
    const unlisted = { kind: "album", id: "trip-2026-01-01", visibility: "unlisted", unlistedSlug: "S".repeat(22) } as const;
    expect(resolveVisibility(NO_FACTS, registry, unlisted)).toEqual({
      visibility: "unlisted",
      reasons: ["album:trip-2026-01-01"],
      people: [],
      unlistedSlug: "S".repeat(22),
    });
    const own = resolveVisibility(facts({ privateKeyword: true }), registry, unlisted);
    expect(own.visibility).toBe("private");
    expect(own.reasons).toEqual(["keyword", "album:trip-2026-01-01"]);
    expect(own.unlistedSlug).toBeUndefined();
    const privateStory = { kind: "story", id: "s-2026-01-01", visibility: "private" } as const;
    expect(resolveVisibility(NO_FACTS, registry, privateStory)).toMatchObject({
      visibility: "private",
      reasons: ["story:s-2026-01-01"],
    });
  });
});

describe("strictest", () => {
  it("orders private over unlisted over public", () => {
    expect(strictest("public", "unlisted")).toBe("unlisted");
    expect(strictest("private", "unlisted")).toBe("private");
    expect(strictest("public", "public")).toBe("public");
  });
});

describe("unlistedSlug", () => {
  it("is 22 base64url characters, stable, and different per id and per secret", () => {
    const slug = unlistedSlug("secret-one", "trip-2026-01-01");
    expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(unlistedSlug("secret-one", "trip-2026-01-01")).toBe(slug);
    expect(unlistedSlug("secret-one", "other-2026-01-01")).not.toBe(slug);
    expect(unlistedSlug("secret-two", "trip-2026-01-01")).not.toBe(slug);
  });
});
