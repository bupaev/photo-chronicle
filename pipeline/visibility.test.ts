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

describe("resolveVisibility: people as keywords and held-back photos", () => {
  it("counts a keyword equal to a registry name as that person, with the allowlist rule", () => {
    expect(resolveVisibility(facts({ keywords: ["street", "BORIS  primerov"] }), registry, undefined)).toMatchObject({
      visibility: "private",
      reasons: ["person:boris"],
      people: ["boris"],
    });
    expect(resolveVisibility(facts({ keywords: ["People|Ada Testova"] }), registry, undefined)).toMatchObject({
      visibility: "public",
      reasons: [],
      people: ["ada"],
    });
  });

  it("holds a photo for review when a keyword under a People parent names nobody it knows", () => {
    const resolved = resolveVisibility(facts({ keywords: ["People|Stranger Name"] }), registry, undefined);
    expect(resolved).toMatchObject({ visibility: "private", reasons: ["needs-review"] });
    // The same keyword is not ambiguous when PersonInImage names the person (then the registry decides).
    expect(
      resolveVisibility(facts({ names: ["Stranger Name"], keywords: ["People|Stranger Name"] }), registry, undefined).reasons,
    ).toEqual(["person:stranger-name"]);
    // A keyword that is not under a people hierarchy is just a tag.
    expect(resolveVisibility(facts({ keywords: ["Places|Berlin", "Stranger Name"] }), registry, undefined).visibility).toBe("public");
  });

  it("holds a photo for review when RegionInfo is present but unreadable", () => {
    expect(resolveVisibility(facts({ regionsUnreadable: true }), registry, undefined)).toMatchObject({
      visibility: "private",
      reasons: ["needs-review"],
    });
  });

  it("still makes the photo private for the hierarchical keyword private", () => {
    expect(resolveVisibility(facts({ keywords: ["Status|Private"], privateKeyword: true }), registry, undefined).reasons).toEqual(["keyword"]);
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

describe("a video the catalogue could not vouch for", () => {
  it("is private with the reason needs-review, and says so even in a public album", () => {
    const facts = { names: [], faces: [], privateKeyword: false, keywords: [], regionsUnreadable: false, needsReview: true };
    expect(resolveVisibility(facts, createRegistry([]), undefined)).toMatchObject({
      visibility: "private",
      reasons: ["needs-review"],
    });
  });
});
