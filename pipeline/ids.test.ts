import { describe, expect, it } from "vitest";
import { albumId, photoIdFromFileName, slugify, transliterate } from "./ids.ts";

describe("photoIdFromFileName", () => {
  it("lowercases and strips the extension", () => {
    expect(photoIdFromFileName("20260910-DSC00012.jpg")).toBe("20260910-dsc00012");
    expect(photoIdFromFileName("20260204-DSC00275-Edit-Edit.JPEG")).toBe(
      "20260204-dsc00275-edit-edit",
    );
  });

  it("keeps dots inside the name", () => {
    expect(photoIdFromFileName("a.b.jpg")).toBe("a.b");
  });
});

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

describe("albumId", () => {
  it("combines slug and date", () => {
    expect(albumId("Rain in Lisbon", "2026-09-10")).toBe("rain-in-lisbon-2026-09-10");
  });

  it("falls back to a generic slug", () => {
    expect(albumId("日本", "2026-01-02")).toBe("album-2026-01-02");
  });
});
