import { describe, expect, it } from "vitest";
import { slugify, transliterate } from "./slug";

describe("transliterate", () => {
  it("transliterates Cyrillic", () => {
    expect(transliterate("Привет, Щука!")).toBe("privet, shchuka!");
    expect(transliterate("Ёлка")).toBe("elka");
  });

  it("transliterates German umlauts and eszett", () => {
    expect(transliterate("Grüße aus Köln")).toBe("gruesse aus koeln");
    expect(transliterate("Ärger")).toBe("aerger");
  });

  it("strips other Latin diacritics", () => {
    expect(transliterate("Café Zürich Łódź")).toBe("cafe zuerich lodz");
  });
});

describe("slugify", () => {
  it("makes lowercase hyphenated ASCII", () => {
    expect(slugify("Rain in Lisbon")).toBe("rain-in-lisbon");
    expect(slugify("  Old   Port!! ")).toBe("old-port");
  });

  it("handles Cyrillic titles", () => {
    expect(slugify("Зимний день")).toBe("zimniy-den");
    expect(slugify("Балкон")).toBe("balkon");
  });

  it("handles umlaut titles", () => {
    expect(slugify("Müllerstraße im Schnee")).toBe("muellerstrasse-im-schnee");
  });

  it("returns an empty string when nothing usable remains", () => {
    expect(slugify("日本")).toBe("");
  });
});
