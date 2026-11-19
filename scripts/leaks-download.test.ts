import { describe, expect, it } from "vitest";
import { buildNeedles, downloadMetadataProblems, findMediaLeaks, mediaMetadataProblems, scanText } from "./leaks.ts";
import type { ChronicleIndex } from "../src/lib/schema.ts";

/** What a public photo download may carry (`downloadMetadataProblems`), on records; real files: `leaks-download-files.test.ts`. */

const CLEAN = {
  "IFD0:Artist": "Ada Fictitious",
  "IFD0:Copyright": "(c) 2026 Ada Fictitious",
  "IFD0:YCbCrPositioning": "Centered",
  "ExifIFD:ExifVersion": "0231",
  "ExifIFD:DateTimeOriginal": "2026:09:10 14:31:53",
  "ExifIFD:OffsetTimeOriginal": "+01:00",
  "ExifIFD:ComponentsConfiguration": "Y, Cb, Cr, -",
  "ExifIFD:ColorSpace": "sRGB",
  "ExifIFD:ExifImageWidth": 480,
  "ExifIFD:ExifImageHeight": 640,
  "File:FileType": "JPEG",
  "Composite:SubSecDateTimeOriginal": "2026:09:10 14:31:53+01:00",
};

describe("downloadMetadataProblems on a record", () => {
  it("passes exactly the date, the credit and the structure", () => {
    expect(downloadMetadataProblems(CLEAN)).toEqual([]);
    expect(downloadMetadataProblems({ "ExifIFD:DateTimeOriginal": "2026:01:01 00:00:00" })).toEqual([]);
  });

  it.each([
    ["GPS", { "GPS:GPSLatitude": "52 deg N" }],
    ["a camera make", { "IFD0:Make": "TESTCAM" }],
    ["a camera model", { "IFD0:Model": "T-1" }],
    ["a lens", { "ExifIFD:LensModel": "TEST 35mm" }],
    ["a serial number", { "ExifIFD:SerialNumber": "SN-1" }],
    ["software", { "IFD0:Software": "Editor" }],
    ["another date", { "ExifIFD:CreateDate": "2026:09:10 14:31:53" }],
    ["a user comment", { "ExifIFD:UserComment": "x" }],
    ["a description", { "IFD0:ImageDescription": "x" }],
    ["a thumbnail", { "IFD1:ThumbnailOffset": 100 }],
    ["XMP", { "XMP-dc:Subject": "berlin" }],
    ["XMP of Lightroom", { "XMP-lr:HierarchicalSubject": "People|Ada" }],
    ["IPTC keywords", { "IPTC:Keywords": "x" }],
    ["maker notes", { "MakerNotes:SerialNumber": "1" }],
    ["MPF", { "MPF0:MPImageType": "x" }],
  ])("fails %s", (_name, extra) => {
    expect(downloadMetadataProblems({ ...CLEAN, ...extra })).toEqual(Object.keys(extra));
  });

  it("is the rule only for a download: any other public JPEG may carry none of it", () => {
    expect(mediaMetadataProblems("2026/a.full.abcd1234.jpg", CLEAN)).toEqual([]);
    expect(mediaMetadataProblems("2026/a.w2048.abcd1234.jpg", CLEAN).length).toBeGreaterThan(0);
    expect(mediaMetadataProblems("2026/a.sprite.abcd1234.jpg", { "IFD0:Artist": "x" })).toEqual(["IFD0:Artist"]);
    expect(mediaMetadataProblems("2026/a.full.abcd1234.jpg", { "GPS:GPSLatitude": "1" })).toEqual(["GPS:GPSLatitude"]);
  });
});

describe("downloads in the other leak checks", () => {
  const download = (id: string, hash: string, prefix: string) => ({ width: 1, height: 1, bytes: 1, path: `${prefix}2026/${id}.full.${hash}.jpg` });
  const record = (id: string, hash: string, visibility: "public" | "private") => {
    const prefix = visibility === "private" ? "private/" : "";
    return {
      id,
      visibility,
      visibilityReasons: [],
      people: [],
      variants: { avif: [{ width: 1, height: 1, bytes: 1, path: `${prefix}2026/${id}.w1.${hash}.avif` }], jpeg: { width: 1, height: 1, bytes: 1, path: `${prefix}2026/${id}.w1.${hash}.jpg` } },
      download: download(id, hash, prefix),
    };
  };
  const index = { photos: [record("open", "11111111", "public"), record("closed", "22222222", "private")], albums: [], stories: [], people: [] } as unknown as ChronicleIndex;

  it("lets a public photo's download be in the public media folder, and flags a private one's", () => {
    expect(findMediaLeaks(["2026/open.full.11111111.jpg"], index, "media")).toEqual([]);
    expect(findMediaLeaks(["2026/closed.full.22222222.jpg"], index, "media").map((leak) => leak.kind)).toEqual(["media-file"]);
  });

  it("treats a private download's name as a needle like any other file of the record", () => {
    const needles = buildNeedles(index);
    expect(scanText("index.html", "x.full.22222222.jpg", needles).map((leak) => leak.kind)).toContain("photo-hash");
    expect(scanText("index.html", "x.full.11111111.jpg", needles)).toEqual([]);
  });
});
