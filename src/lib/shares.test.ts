import { describe, expect, it } from "vitest";
import { collectionHref } from "./collection/href";
import { photoHref } from "./photo/href";
import {
  EMPTY_SHARES,
  SHARE_ID_PATTERN,
  expiryAfter,
  isActive,
  parseShares,
  serializeShares,
  sharePath,
  validateDays,
} from "./shares";

// A fictitious, canonical id: 22 characters of base64url ending in one of A, Q, g, w.
const ID = "Zm9vYmFyYmF6cXV4MTIzNA".slice(0, 21) + "A";
const record = (over: object = {}) => ({
  id: ID,
  kind: "album",
  target: "summer-2025-06-14",
  path: "/album/summer-2025-06-14/",
  created: 1_800_000_000,
  expires: 1_800_000_000 + 14 * 86_400,
  ...over,
});
const file = (...shares: object[]) => JSON.stringify({ version: 1, shares });

describe("SHARE_ID_PATTERN", () => {
  it("accepts only the canonical spelling of 128 bits", () => {
    expect(SHARE_ID_PATTERN.test(ID)).toBe(true);
    for (const last of ["A", "Q", "g", "w"]) expect(SHARE_ID_PATTERN.test(`${"x".repeat(21)}${last}`)).toBe(true);
    for (const bad of [
      "x".repeat(21) + "B", // a last character with stray low bits: the same bytes spelled differently
      "x".repeat(21) + "=",
      "x".repeat(20) + "A",
      "x".repeat(22) + "A",
      "x".repeat(21) + "A\n",
      "x".repeat(21) + "+",
      " " + "x".repeat(20) + "A",
      "",
    ]) {
      expect(SHARE_ID_PATTERN.test(bad), bad).toBe(false);
    }
  });
});

describe("sharePath", () => {
  it("is the ordinary URL of the item", () => {
    expect(sharePath("album", "a b")).toBe(collectionHref("album", "a b"));
    expect(sharePath("story", "s-1")).toBe(collectionHref("story", "s-1"));
    expect(sharePath("photo", "x y")).toBe(photoHref("x y"));
  });
});

describe("parseShares", () => {
  it("reads what serializeShares writes", () => {
    const text = file(record({ note: "for a friend" }));
    const parsed = parseShares(text);
    expect(parsed.shares[0]).toMatchObject({ kind: "album", note: "for a friend" });
    expect(parseShares(serializeShares(parsed))).toEqual(parsed);
    expect(parseShares(serializeShares(EMPTY_SHARES))).toEqual(EMPTY_SHARES);
  });

  it("refuses anything else, and never puts an id in the message", () => {
    const bad: Record<string, string> = {
      "not json": "{",
      "wrong version": JSON.stringify({ version: 2, shares: [] }),
      "no shares": JSON.stringify({ version: 1 }),
      "extra key in the file": JSON.stringify({ version: 1, shares: [], more: 1 }),
      "extra key in a record": file(record({ secret: "x" })),
      "bad id": file(record({ id: "x".repeat(21) + "B" })),
      "bad kind": file(record({ kind: "person" })),
      "path of another item": file(record({ path: "/album/other/" })),
      "path with a traversal": file(record({ target: "../x", path: "/album/..%2Fx/" })),
      "target with a slash": file(record({ target: "a/b", path: "/album/a%2Fb/" })),
      "empty target": file(record({ target: "", path: "/album//" })),
      "expires before created": file(record({ expires: 1 })),
      "float time": file(record({ expires: 1_800_000_000.5 })),
      "string time": file(record({ expires: "1900000000" })),
      "empty note": file(record({ note: "" })),
      "duplicate ids": file(record(), record()),
    };
    for (const [why, text] of Object.entries(bad)) {
      expect(() => parseShares(text), why).toThrow(/shares\.json/);
      try {
        parseShares(text);
      } catch (error) {
        expect(String(error), why).not.toContain(ID);
      }
    }
  });
});

describe("expiry", () => {
  it("counts the boundary second as expired", () => {
    expect(isActive({ expires: 100 }, 99)).toBe(true);
    expect(isActive({ expires: 100 }, 100)).toBe(false);
    expect(isActive({ expires: 100 }, 101)).toBe(false);
  });

  it("is a whole number of days from now, 1 to 90", () => {
    expect(expiryAfter(1000, 2)).toBe(1000 + 2 * 86_400);
    expect(validateDays(1)).toBe(1);
    expect(validateDays(90)).toBe(90);
    for (const bad of [0, 91, -1, 1.5, Number.NaN]) expect(() => validateDays(bad), String(bad)).toThrow(/1 to 90/);
  });
});
