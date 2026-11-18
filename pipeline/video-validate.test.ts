import { describe, expect, it } from "vitest";
import { atomProblems, metadataProblems, probeProblems, topLevelAtoms } from "./video-validate.ts";
import type { VideoProbe } from "./video-probe.ts";

const probe: VideoProbe = {
  codec: "h264",
  codedWidth: 1920,
  codedHeight: 1080,
  width: 1920,
  height: 1080,
  rotation: 0,
  rFrameRate: { num: 30, den: 1 },
  avgFrameRate: { num: 30, den: 1 },
  variableFrameRate: false,
  duration: 10.1,
  hasAudio: true,
  audioIndex: 0,
  colorTransfer: "bt709",
  streamCount: 2,
  videoStreamCount: 1,
};
const expected = { width: 1920, height: 1080, sourceDuration: 10 };

describe("probeProblems", () => {
  it("accepts what the recipe makes", () => {
    expect(probeProblems(probe, expected)).toEqual([]);
    expect(probeProblems({ ...probe, hasAudio: false, streamCount: 1 }, expected)).toEqual([]);
  });

  it("names each deviation", () => {
    expect(probeProblems({ ...probe, codec: "hevc" }, expected)).toEqual(["codec hevc, expected h264"]);
    expect(probeProblems({ ...probe, codedWidth: 1280 }, expected)[0]).toContain("size 1280x1080");
    expect(probeProblems({ ...probe, rotation: 90 }, expected)[0]).toContain("rotation");
    expect(probeProblems({ ...probe, duration: 11 }, expected)[0]).toContain("duration 11.00 s");
    expect(probeProblems({ ...probe, duration: 10.4 }, expected)).toEqual([]);
    expect(probeProblems({ ...probe, duration: null }, expected)).toEqual(["no duration"]);
    expect(probeProblems({ ...probe, streamCount: 3 }, expected)).toHaveLength(1);
    expect(probeProblems({ ...probe, videoStreamCount: 2, streamCount: 3 }, expected)[0]).toContain("2 video streams");
  });
});

describe("metadataProblems", () => {
  const clean = {
    "System:FileModifyDate": "2026:11:18 22:05:55+01:00",
    "QuickTime:CreateDate": "0000:00:00 00:00:00",
    "Track1:MediaModifyDate": "0000:00:00 00:00:00",
    "Track1:HandlerDescription": "VideoHandler",
    "Track2:HandlerDescription": "SoundHandler",
    "Track1:ImageWidth": 640,
    "QuickTime:MajorBrand": "MP4 Base Media v1",
    "Composite:Rotation": 0,
  };

  it("accepts zero dates, generic handlers and structural fields", () => {
    expect(metadataProblems(clean)).toEqual([]);
  });

  it.each([
    ["Composite:GPSLatitude", 52.5],
    ["UserData:GPSCoordinates", "+52+013/"],
    ["Keys:GPSCoordinates", "+52+013/"],
    ["UserData:xyz", "+52+013/"],
    ["XMP-x:XMPToolkit", "x"],
    ["XMP-dc:Subject", "private"],
    ["Keys:Model", "Pixel"],
    ["ItemList:Encoder", "Lavf"],
    ["QuickTime:CreateDate", "2026:01:12 13:34:00"],
    ["Track1:TrackCreateDate", "2026:01:12 13:34:00"],
    ["Track3:HandlerDescription", "MetaHandle"],
    ["QuickTime:Software", "x"],
  ])("rejects %s", (key, value) => {
    expect(metadataProblems({ ...clean, [key]: value })).toHaveLength(1);
  });
});

describe("moov before mdat", () => {
  const box = (type: string, size: number): Buffer => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(size, 0);
    header.write(type, 4, "latin1");
    return Buffer.concat([header, Buffer.alloc(size - 8)]);
  };
  const reader = (file: Buffer) => async (offset: number, length: number) => file.subarray(offset, offset + length);

  it("lists the top-level boxes in order and accepts fast start", async () => {
    const file = Buffer.concat([box("ftyp", 24), box("moov", 100), box("mdat", 500)]);
    const atoms = await topLevelAtoms(reader(file), file.length);
    expect(atoms.map((atom) => atom.type)).toEqual(["ftyp", "moov", "mdat"]);
    expect(atomProblems(atoms)).toEqual([]);
  });

  it("rejects mdat first, and a file that does not start with ftyp", async () => {
    const late = Buffer.concat([box("ftyp", 24), box("mdat", 500), box("moov", 100)]);
    expect(atomProblems(await topLevelAtoms(reader(late), late.length))).toEqual(["moov comes after mdat (no fast start)"]);
    const odd = Buffer.concat([box("free", 16), box("moov", 100), box("mdat", 50)]);
    expect(atomProblems(await topLevelAtoms(reader(odd), odd.length))).toEqual(["the file does not start with ftyp"]);
    expect(atomProblems([{ type: "ftyp", size: 8 }])).toEqual(["moov or mdat is missing"]);
  });

  it("reads a 64-bit box size and a box that runs to the end", async () => {
    const wide = Buffer.alloc(16);
    wide.writeUInt32BE(1, 0);
    wide.write("mdat", 4, "latin1");
    wide.writeBigUInt64BE(BigInt(16 + 100), 8);
    const file = Buffer.concat([box("ftyp", 24), box("moov", 40), wide, Buffer.alloc(100)]);
    expect((await topLevelAtoms(reader(file), file.length)).map((a) => a.type)).toEqual(["ftyp", "moov", "mdat"]);
    const toEnd = Buffer.concat([box("ftyp", 24), Buffer.from([0, 0, 0, 0, ...Buffer.from("mdat", "latin1")]), Buffer.alloc(40)]);
    const atoms = await topLevelAtoms(reader(toEnd), toEnd.length);
    expect(atoms[1]).toEqual({ type: "mdat", size: 48 });
  });
});
