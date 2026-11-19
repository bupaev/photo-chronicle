import { describe, expect, it } from "vitest";
import { scaleToLongEdge, variantPath } from "../src/lib/media-spec.ts";
import {
  ENCODING_SETTINGS,
  downloadHash8,
  hashSettings,
  orientedSize,
  planVariants,
  serializeSettings,
  variantExtension,
} from "./photo-variants.ts";

const edges = (plans: ReturnType<typeof planVariants>) =>
  plans.avif.map((p) => p.longEdge);

describe("orientedSize", () => {
  it("swaps for orientations 5-8", () => {
    expect(orientedSize(4096, 2731, 6)).toEqual({ width: 2731, height: 4096 });
    expect(orientedSize(4096, 2731, 8)).toEqual({ width: 2731, height: 4096 });
  });

  it("keeps the size otherwise", () => {
    expect(orientedSize(4096, 2731, 1)).toEqual({ width: 4096, height: 2731 });
    expect(orientedSize(4096, 2731, undefined)).toEqual({ width: 4096, height: 2731 });
  });
});

describe("scaleToLongEdge", () => {
  it("scales landscape by width", () => {
    expect(scaleToLongEdge(4096, 2731, 400)).toEqual({ width: 400, height: 267 });
  });

  it("scales portrait by height", () => {
    expect(scaleToLongEdge(2731, 4096, 400)).toEqual({ width: 267, height: 400 });
  });
});

describe("planVariants", () => {
  it("plans all sizes for a 4096 landscape source", () => {
    const plans = planVariants(4096, 2731);
    expect(edges(plans)).toEqual([400, 800, 1600, 2560, 4096]);
    expect(plans.avif[0]).toMatchObject({
      width: 400,
      height: 267,
      quality: 50,
      sharpen: true,
    });
    expect(plans.avif[2]).toMatchObject({
      width: 1600,
      height: 1067,
      quality: 55,
      sharpen: false,
    });
    expect(plans.jpeg).toMatchObject({
      format: "jpeg",
      longEdge: 2048,
      width: 2048,
      height: 1366,
    });
  });

  it("uses the long edge for a portrait source", () => {
    const plans = planVariants(2731, 4096);
    expect(edges(plans)).toEqual([400, 800, 1600, 2560, 4096]);
    expect(plans.avif[0]).toMatchObject({ width: 267, height: 400 });
    expect(plans.jpeg).toMatchObject({ width: 1366, height: 2048 });
  });

  it("never upscales and adds a top variant at source size", () => {
    const plans = planVariants(3000, 2000);
    expect(edges(plans)).toEqual([400, 800, 1600, 2560, 3000]);
    expect(plans.avif.at(-1)).toMatchObject({ width: 3000, height: 2000, quality: 55 });
    expect(plans.jpeg.longEdge).toBe(2048);
  });

  it("handles sources smaller than the smallest variant", () => {
    const plans = planVariants(300, 200);
    expect(edges(plans)).toEqual([300]);
    expect(plans.jpeg).toMatchObject({ longEdge: 300, width: 300, height: 200 });
  });

  it("does not duplicate a size equal to the source", () => {
    expect(edges(planVariants(1600, 900))).toEqual([400, 800, 1600]);
  });

  it("emits the JPEG at source size below 2048", () => {
    expect(planVariants(1500, 1000).jpeg.longEdge).toBe(1500);
  });

  it("keeps AVIF ascending", () => {
    const sorted = [...edges(planVariants(2000, 1000))].sort((a, b) => a - b);
    expect(edges(planVariants(2000, 1000))).toEqual(sorted);
  });
});

describe("settings hash and paths", () => {
  it("is stable and sensitive to the serialized settings", () => {
    expect(hashSettings()).toBe(hashSettings());
    expect(hashSettings()).toMatch(/^[0-9a-f]{64}$/);
    expect(serializeSettings()).toContain('"effort":4');
  });

  it("serializes byte for byte as when the sizes were a setting, so existing media keeps its names", () => {
    // Golden values taken before the variant sizes left `ENCODING_SETTINGS`: changing either is
    // a re-encode of every photo and a rename of every media file.
    expect(serializeSettings()).toBe(
      '{"avif":{"sizes":[400,800,1600,2560,4096],"qualityBySize":{"400":50,"800":50,"1600":55,"2560":55,"4096":55},"topQuality":55,"effort":4},"jpeg":{"longEdge":2048,"quality":80,"mozjpeg":true,"progressive":true},"sharpen":{"maxLongEdge":800,"sigma":0.6}}',
    );
    expect(hashSettings()).toBe("36ecff78970fbc131292da774a7b0e80efe28991b7a1a5aa4b641424d094e03d");
  });

  it("names a download from the source, the capture time and the download settings only", () => {
    const identity = { sourceHash: "a".repeat(64), takenAt: "2026-09-10T14:31:53", utcOffset: "+01:00" };
    const hash = downloadHash8(identity);
    expect(hash).toMatch(/^[0-9a-f]{8}$/);
    expect(downloadHash8({ ...identity })).toBe(hash);
    expect(downloadHash8({ ...identity, sourceHash: "b".repeat(64) })).not.toBe(hash);
    expect(downloadHash8({ ...identity, takenAt: "2026-09-10T14:31:54" })).not.toBe(hash);
    expect(downloadHash8({ ...identity, utcOffset: null })).not.toBe(hash);
    const quality = { ...ENCODING_SETTINGS, download: { ...ENCODING_SETTINGS.download, quality: 79 } };
    expect(downloadHash8(identity, quality)).not.toBe(hash);
    // The variants' settings are not part of it, and the download's are not part of theirs.
    const avif = { ...ENCODING_SETTINGS, avif: { ...ENCODING_SETTINGS.avif, qualityBySize: { ...ENCODING_SETTINGS.avif.qualityBySize, 400: 49 } } };
    expect(downloadHash8(identity, avif)).toBe(hash);
    expect(serializeSettings(quality)).toBe(serializeSettings());
    expect(hashSettings(quality)).toBe(hashSettings());
    expect(ENCODING_SETTINGS.download).toMatchObject({ quality: 80, mozjpeg: true });
  });

  it("formats media paths", () => {
    expect(variantPath("2026", "20260910-dsc00012", 800, "abcd1234", variantExtension("avif"))).toBe(
      "2026/20260910-dsc00012.w800.abcd1234.avif",
    );
    expect(variantPath("2026", "x", 2048, "abcd1234", variantExtension("jpeg"))).toBe(
      "2026/x.w2048.abcd1234.jpg",
    );
  });
});
