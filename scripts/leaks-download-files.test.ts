import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeDownload } from "../pipeline/photo-encode.ts";
import { mediaMetadataProblems } from "./leaks.ts";

/** The leak rule for a public download, on files the pipeline's encoder really writes. */

describe("downloadMetadataProblems on real files", () => {
  let dir: string;
  let exiftool: ExifTool;
  const source = () => join(dir, "source.jpg");

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "chronicle-leaks-download-"));
    exiftool = new ExifTool();
    await sharp({ create: { width: 30, height: 20, channels: 3, background: "#456" } }).jpeg().toFile(source());
  });

  afterAll(async () => {
    await exiftool.end();
    await rm(dir, { recursive: true, force: true });
  });

  const problems = async (file: string) => mediaMetadataProblems(file, { ...(await exiftool.readRaw(file, ["-G1", "-s", "-a", "-ee"])) });

  it("passes what the pipeline writes: the date, the credit and nothing else", async () => {
    const { data } = await encodeDownload(source(), { takenAt: "2026-09-10T14:31:53", utcOffset: "+01:00", artist: "Ada Fictitious", copyright: "(c) Ada Fictitious" });
    const file = join(dir, "ok.full.abcd1234.jpg");
    await writeFile(file, data);
    expect(await problems(file)).toEqual([]);
  });

  it("fails a download that kept the place, the camera or the keywords of its source", async () => {
    const { data } = await encodeDownload(source(), { takenAt: "2026-09-10T14:31:53", utcOffset: null });
    const file = join(dir, "bad.full.abcd1234.jpg");
    await writeFile(file, data);
    await exiftool.write(file, { GPSLatitude: 52.5, GPSLatitudeRef: "N", GPSLongitude: 13.4, GPSLongitudeRef: "E", Make: "TESTCAM", Subject: ["berlin"] }, { writeArgs: ["-overwrite_original"] });
    const found = await problems(file);
    expect(found).toEqual(expect.arrayContaining(["GPS:GPSLatitude", "GPS:GPSLongitude", "IFD0:Make", "XMP-dc:Subject"]));
  });

  it("fails a download that only has a camera's make in it", async () => {
    const { data } = await encodeDownload(source(), { takenAt: "2026-09-10T14:31:53", utcOffset: null });
    const file = join(dir, "make.full.abcd1234.jpg");
    await writeFile(file, data);
    await exiftool.write(file, { Make: "TESTCAM" }, { writeArgs: ["-overwrite_original"] });
    expect(await problems(file)).toEqual(["IFD0:Make"]);
  });
});
