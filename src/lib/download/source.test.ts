import { describe, expect, it } from "vitest";
import { formatBytes } from "./bytes";
import { downloadFileName, downloadSource, type Downloadable } from "./source";

const photo = (id: string, prefix = ""): Downloadable => ({
  id,
  kind: "photo",
  download: { path: `${prefix}2026/${id}.full.abcd1234.jpg`, bytes: 1_300_000, width: 4000, height: 3000 },
});

const clip = (id: string): Downloadable => ({
  id,
  kind: "video",
  video: {
    duration: 3,
    sources: [
      { path: `2026/${id}.video.abcd1234.mp4`, type: "video/mp4", codec: "avc1", width: 1920, height: 1080, bytes: 17_600_000 },
      { path: `2026/${id}.video.abcd1234.mp4`, type: "video/mp4", codec: "avc1", width: 1280, height: 720, bytes: 9 },
    ],
    sprite: { path: `2026/${id}.sprite.abcd1234.jpg`, columns: 3, rows: 3, frames: 9, cellWidth: 1, cellHeight: 1, times: [] },
    hasAudio: false,
  },
});

describe("what is downloaded", () => {
  it("is a photo's full JPEG and a video's first rendition, named by the id", () => {
    expect(downloadSource(photo("p-1"))).toEqual({
      id: "p-1",
      path: "2026/p-1.full.abcd1234.jpg",
      bytes: 1_300_000,
      extension: "jpg",
      kind: "photo",
    });
    expect(downloadSource(clip("c-1"))).toMatchObject({ extension: "mp4", kind: "video", bytes: 17_600_000 });
    expect(downloadFileName(downloadSource(clip("c-1")))).toBe("c-1.mp4");
    expect(downloadFileName(downloadSource(photo("p-1")))).toBe("p-1.jpg");
  });

  it("keeps the audience prefix of the path as it is", () => {
    expect(downloadSource(photo("p-1", "private/")).path).toBe("private/2026/p-1.full.abcd1234.jpg");
  });
});

describe("formatBytes", () => {
  it("writes decimal units with one decimal from megabytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(340_400)).toBe("340 KB");
    expect(formatBytes(1_300_000)).toBe("1.3 MB");
    expect(formatBytes(17_600_000)).toBe("17.6 MB");
    expect(formatBytes(1_240_000_000)).toBe("1.24 GB");
  });
});
