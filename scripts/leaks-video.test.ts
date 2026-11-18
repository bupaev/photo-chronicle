import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExifTool } from "exiftool-vendored";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { videoMetadataProblems } from "./leaks.ts";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
if (!hasFfmpeg) console.warn("leaks-video.test.ts: ffmpeg is not installed; the tests with real MP4 files are skipped.");

/** What a clean encode reads as (`exiftool -G1 -a -s`): structural fields only. */
const CLEAN = {
  "System:FileName": "a.mp4",
  "File:FileType": "MP4",
  "QuickTime:MajorBrand": "MP4 Base Media v1 [IS0 14496-12:2003]",
  "QuickTime:CreateDate": "0000:00:00 00:00:00",
  "QuickTime:ModifyDate": "0000:00:00 00:00:00",
  "QuickTime:HandlerType": "Metadata",
  "QuickTime:HandlerVendorID": "Apple",
  "Track1:TrackCreateDate": "0000:00:00 00:00:00",
  "Track1:MediaCreateDate": "0000:00:00 00:00:00",
  "Track1:HandlerType": "Video Track",
  "Track1:HandlerDescription": "VideoHandler",
  "Track1:CompressorID": "avc1",
  "Track1:ColorPrimaries": "BT.709",
  "Track2:HandlerDescription": "SoundHandler",
  "ItemList:Encoder": "Lavf61.1.100",
  "Composite:ImageSize": "64x64",
};

describe("videoMetadataProblems on a record", () => {
  it("passes structural fields, generic handlers, zero timestamps and the encoder", () => {
    expect(videoMetadataProblems(CLEAN)).toEqual([]);
  });

  it("fails a location in any spelling", () => {
    expect(videoMetadataProblems({ ...CLEAN, "Composite:GPSPosition": "52 deg N, 13 deg E" })).not.toEqual([]);
    expect(videoMetadataProblems({ ...CLEAN, "Keys:GPSCoordinates": "x" })).not.toEqual([]);
    expect(videoMetadataProblems({ ...CLEAN, "UserData:GPSCoordinates": "+52.5200+013.4050/" })).not.toEqual([]);
    expect(videoMetadataProblems({ ...CLEAN, "UserData:©xyz": "+52.5200+013.4050/" })).not.toEqual([]);
    expect(videoMetadataProblems({ ...CLEAN, "Doc1:GPSLatitude": "52 deg" })).not.toEqual([]);
    // An ISO 6709 string under a tag with an innocent name.
    expect(videoMetadataProblems({ ...CLEAN, "Keys:Comment": "+52.5200+013.4050/" })).not.toEqual([]);
  });

  it("fails a date that is not zero, XMP, extra items and a custom handler name", () => {
    expect(videoMetadataProblems({ ...CLEAN, "QuickTime:CreateDate": "2020:01:02 03:04:05" })).toEqual(["date (QuickTime:CreateDate)"]);
    expect(videoMetadataProblems({ ...CLEAN, "Keys:CreationDate": "2020:01:02 03:04:05+01:00" })).toContain("date (Keys:CreationDate)");
    expect(videoMetadataProblems({ ...CLEAN, "XMP-dc:Title": "x" })).toEqual(["XMP (XMP-dc:Title)"]);
    expect(videoMetadataProblems({ ...CLEAN, "ItemList:Title": "x" })).toEqual(["item (ItemList:Title)"]);
    expect(videoMetadataProblems({ ...CLEAN, "Keys:Model": "x" })).toEqual(["item (Keys:Model)"]);
    expect(videoMetadataProblems({ ...CLEAN, "Track1:HandlerDescription": "Studio Camera A" })).toEqual(["custom handler name (Track1:HandlerDescription)"]);
    expect(videoMetadataProblems({ ...CLEAN, "ExifIFD:Make": "x" })).not.toEqual([]);
  });
});

/** Tiny synthetic MP4s from ffmpeg, read by ExifTool the way `pnpm check:leaks` reads them. */
describe.skipIf(!hasFfmpeg)("videoMetadataProblems on real MP4 files", () => {
  let dir = "";
  const exiftool = new ExifTool({ taskTimeoutMillis: 30_000 });
  const make = (name: string, extra: string[]): string => {
    const file = join(dir, name);
    execFileSync(
      "ffmpeg",
      ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=64x64:d=0.5:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", ...extra, file],
      { stdio: "ignore" },
    );
    return file;
  };
  const read = async (file: string) => videoMetadataProblems({ ...(await exiftool.readRaw(file, ["-G1", "-s", "-a", "-ee"])) });
  const STRIP = ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact"];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "leaks-video-"));
  });
  afterAll(async () => {
    await exiftool.end();
    await rm(dir, { recursive: true, force: true });
  });

  it("a clean file passes", async () => {
    expect(await read(make("clean.mp4", STRIP))).toEqual([]);
  });

  it("a file with a location fails", async () => {
    const problems = await read(make("gps.mp4", [...STRIP, "-metadata", "location=+52.5200+013.4050/"]));
    expect(problems.some((problem) => problem.startsWith("location"))).toBe(true);
  });

  it("a file with a creation time fails", async () => {
    const problems = await read(make("dated.mp4", [...STRIP, "-metadata", "creation_time=2020-01-02T03:04:05Z"]));
    expect(problems.some((problem) => problem.startsWith("date"))).toBe(true);
  });

  it("a file with a title and a custom handler name fails", async () => {
    const titled = await read(make("titled.mp4", [...STRIP, "-metadata", "title=Holiday"]));
    expect(titled).toContain("item (ItemList:Title)");
    const handler = await read(make("handler.mp4", [...STRIP, "-metadata:s:v", "handler_name=Studio Camera A"]));
    expect(handler.some((problem) => problem.startsWith("custom handler name"))).toBe(true);
  });
});
