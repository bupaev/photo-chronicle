import { describe, expect, it } from "vitest";
import { isValidDate, parseFileNameDate, parseFolderName } from "./folder-name.ts";

describe("parseFolderName", () => {
  it("parses the compact format", () => {
    expect(parseFolderName("20260910 - Rain in Lisbon")).toEqual({
      date: "2026-09-10",
      title: "Rain in Lisbon",
    });
  });

  it("parses the ISO format", () => {
    expect(parseFolderName("2026-09-10 Rain in Lisbon")).toEqual({
      date: "2026-09-10",
      title: "Rain in Lisbon",
    });
    expect(parseFolderName("2026-09-10 - Rain in Lisbon")?.title).toBe("Rain in Lisbon");
  });

  it("keeps Cyrillic and umlaut titles intact", () => {
    expect(parseFolderName("20260214 - Зимний день")?.title).toBe("Зимний день");
    expect(parseFolderName("2026-02-14 Grüße aus Köln")?.title).toBe("Grüße aus Köln");
  });

  it("tolerates a missing space around the dash", () => {
    expect(parseFolderName("20260910-Berlin")?.title).toBe("Berlin");
  });

  it("returns null for other names", () => {
    expect(parseFolderName("Berlin")).toBeNull();
    expect(parseFolderName("20260910")).toBeNull();
    expect(parseFolderName("20260910 - ")).toBeNull();
    expect(parseFolderName("2026-09-10")).toBeNull();
  });

  it("rejects impossible dates", () => {
    expect(parseFolderName("20261340 - Nope")).toBeNull();
    expect(parseFolderName("20260230 - Nope")).toBeNull();
  });
});

describe("isValidDate", () => {
  it("handles leap years", () => {
    expect(isValidDate(2024, 2, 29)).toBe(true);
    expect(isValidDate(2026, 2, 29)).toBe(false);
  });
});

describe("parseFileNameDate", () => {
  it("reads the YYYYMMDD prefix", () => {
    expect(parseFileNameDate("20260910-DSC00012.jpg")).toBe("2026-09-10");
  });

  it("returns null without a valid prefix", () => {
    expect(parseFileNameDate("DSC00012.jpg")).toBeNull();
    expect(parseFileNameDate("20261399-DSC.jpg")).toBeNull();
    expect(parseFileNameDate("202609101-DSC.jpg")).toBeNull();
  });
});
