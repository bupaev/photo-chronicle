import { describe, expect, it } from "vitest";
import { resolveVideoMetadata, unionFacts } from "./video-metadata.ts";
import type { CachedVideoMetadata, CatalogueAnswer } from "./video-metadata.ts";
import { NO_FACTS } from "./photo-metadata.ts";
import type { RawExif } from "./photo-metadata.ts";
import { createRegistry } from "./people.ts";
import { resolveVisibility } from "./visibility.ts";

const NOW = new Date("2026-11-18T12:00:00Z");
/** What ExifTool reads from a phone's file: a UTC instant and a location, and nothing descriptive. */
const fileRaw: RawExif = {
  createDate: "2026:01:12 13:34:00",
  gpsLatitude: 48.2,
  gpsLongitude: 16.37,
  make: "TESTCAM",
};
const found = (overrides: Partial<Extract<CatalogueAnswer, { status: "found" }>> = {}): CatalogueAnswer => ({
  status: "found",
  catalogue: "cat2026",
  xmp: "<xmp/>",
  keywords: [],
  hierarchical: [],
  captureTime: "2026-01-12T14:34:00.000",
  ...overrides,
});

const resolve = (answer: CatalogueAnswer, extra: { xmp?: RawExif; cached?: CachedVideoMetadata; file?: RawExif } = {}) =>
  resolveVideoMetadata({
    fileName: "20260112-clip.mp4",
    fileRaw: extra.file ?? fileRaw,
    answer,
    neighbours: [],
    now: NOW,
    cached: extra.cached,
    readXmp: async () => extra.xmp ?? {},
  });

describe("resolveVideoMetadata", () => {
  it("maps the catalogue's XMP like a photo's and takes the capture time from Lightroom", async () => {
    const result = await resolve(found(), {
      xmp: { xmpTitle: "Harbour", xmpDescription: "Boats.", xmpSubject: ["harbour", "Private "], dateTimeOriginal: "1999:01:01 00:00:00" },
    });
    expect(result.source).toBe("catalogue");
    expect(result.metadata).toMatchObject({ title: "Harbour", description: "Boats.", takenAt: "2026-01-12T14:34:00", utcOffset: "+01:00", tags: ["harbour"] });
    expect(result.facts.privateKeyword).toBe(true);
    // The file's GPS fills in when the XMP has none.
    expect(result.metadata.gps).toEqual({ lat: 48.2, lon: 16.37 });
    expect(result.metadata.camera).toEqual({ make: "TESTCAM" });
  });

  it("prefers the GPS of the catalogue to the file's", async () => {
    const result = await resolve(found(), { xmp: { gpsLatitude: 50, gpsLongitude: 10 } });
    expect(result.metadata.gps).toEqual({ lat: 50, lon: 10 });
  });

  it("counts the catalogue's own keyword tables, title and caption as well as its XMP", async () => {
    const result = await resolve(found({ keywords: ["Private"], hierarchical: ["People|Ada Example"], title: "T", caption: "C" }));
    expect(result.facts.privateKeyword).toBe(true);
    expect(result.facts.names).toEqual(["Ada Example"]);
    expect(result.metadata).toMatchObject({ title: "T", description: "C" });
    expect(resolveVisibility(result.facts, createRegistry([]), undefined)).toMatchObject({ visibility: "private", reasons: ["keyword", "person:ada-example"] });
  });

  it("takes the union of the privacy signals of the catalogue and the file", async () => {
    const result = await resolve(found(), { file: { ...fileRaw, xmpSubject: ["private"] } });
    expect(result.facts.privateKeyword).toBe(true);
  });

  it("holds back a video that is not found, ambiguous, or not looked up, as needs-review", async () => {
    for (const answer of [
      { status: "not-found" },
      { status: "ambiguous", where: ["cat2026", "cat2025"] },
      { status: "unavailable", catalogue: "cat2026", reason: "locked" },
      { status: "unconfigured" },
    ] as CatalogueAnswer[]) {
      const result = await resolve(answer);
      expect(result.source).toBe("unmatched");
      expect(result.warnings[0]).toContain("held back as private (needs-review)");
      const visibility = resolveVisibility(result.facts, createRegistry([]), undefined);
      expect(visibility).toMatchObject({ visibility: "private", reasons: ["needs-review"] });
      // The file's own date and GPS still map; the owner's time zone gives the offset, with a warning.
      expect(result.metadata).toMatchObject({ takenAt: "2026-01-12T14:34:00", utcOffset: "+01:00" });
      expect(result.warnings.some((warning) => warning.includes("time zone"))).toBe(true);
    }
  });

  it("uses the cached catalogue values, with a warning, when the catalogue cannot be read", async () => {
    const first = await resolve(found(), { xmp: { xmpTitle: "Harbour", xmpSubject: ["harbour"] } });
    const cached: CachedVideoMetadata = { metadata: first.metadata, facts: first.facts, source: first.source, metadataHash: first.metadataHash };
    for (const answer of [{ status: "unavailable", catalogue: "cat2026", reason: "locked" }, { status: "unconfigured" }] as CatalogueAnswer[]) {
      const again = await resolve(answer, { cached });
      expect(again.metadata.title).toBe("Harbour");
      expect(again.source).toBe("catalogue");
      expect(again.metadataHash).toBe(first.metadataHash);
      expect(again.warnings).toHaveLength(1);
      expect(resolveVisibility(again.facts, createRegistry([]), undefined).visibility).toBe("public");
    }
    // Values of an unmatched video are not "catalogue values": it stays held back.
    const held = await resolve({ status: "unconfigured" }, { cached: { ...cached, source: "unmatched" } });
    expect(held.facts.needsReview).toBe(true);
  });

  it("changes its fingerprint with the catalogue's values and the capture time, not with nothing", async () => {
    const a = await resolve(found());
    expect((await resolve(found())).metadataHash).toBe(a.metadataHash);
    expect((await resolve(found({ keywords: ["x"] }))).metadataHash).not.toBe(a.metadataHash);
    expect((await resolve(found({ captureTime: "2026-01-12T14:35:00.000" }))).metadataHash).not.toBe(a.metadataHash);
    expect((await resolve({ status: "not-found" })).metadataHash).not.toBe(a.metadataHash);
  });

  it("rejects a video with no usable date and no date in its name", async () => {
    await expect(
      resolveVideoMetadata({ fileName: "clip.mp4", fileRaw: { createDate: "0000:00:00 00:00:00" }, answer: { status: "not-found" }, neighbours: [], now: NOW, readXmp: async () => ({}) }),
    ).rejects.toThrow(/no usable capture time/);
  });
});

describe("unionFacts", () => {
  it("keeps every name, keyword and doubt of both", () => {
    const a = { ...NO_FACTS, names: ["Ada"], keywords: ["x"], privateKeyword: false };
    const b = { ...NO_FACTS, names: ["ada", "Bo"], keywords: ["X", "y"], privateKeyword: true, regionsUnreadable: true, needsReview: true };
    expect(unionFacts(a, b)).toEqual({ names: ["Ada", "Bo"], faces: [], keywords: ["x", "y"], privateKeyword: true, regionsUnreadable: true, needsReview: true });
    expect(unionFacts(NO_FACTS, NO_FACTS).needsReview).toBeUndefined();
  });
});
