import { describe, expect, it } from "vitest";
import {
  archiveEntries,
  decodeDownloadFile,
  downloadFileHref,
  downloadTotals,
  toDownloadFile,
} from "./file";
import type { Downloadable } from "./source";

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

describe("the downloads file", () => {
  const file = toDownloadFile("album-id", [photo("a"), clip("b"), photo("c")]);

  it("lists id, path and bytes in the order given, and counts them", () => {
    expect(file.items.map(([id]) => id)).toEqual(["a", "b", "c"]);
    expect(downloadTotals(file)).toEqual({ count: 3, bytes: 1_300_000 * 2 + 17_600_000 });
  });

  it("round-trips through JSON and rejects what is not a file", () => {
    expect(decodeDownloadFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
    for (const bad of [
      null,
      "x",
      {},
      { name: "", items: [] },
      { name: "a", items: [["a", "x.png", 1]] },
      { name: "a", items: [["a", "x.jpg", -1]] },
      { name: "a", items: [["a", "x.jpg"]] },
      { name: "a", items: [[1, "x.jpg", 1]] },
    ]) {
      expect(decodeDownloadFile(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("names the archive's files NN-<id>.<ext> in order, widening the number for a hundred files", () => {
    expect(archiveEntries(file).map((entry) => entry.name)).toEqual(["01-a.jpg", "02-b.mp4", "03-c.jpg"]);
    const hundred = toDownloadFile("x", Array.from({ length: 100 }, (_, index) => photo(`p${index}`)));
    const names = archiveEntries(hundred).map((entry) => entry.name);
    expect(names[0]).toBe("001-p0.jpg");
    expect(names[99]).toBe("100-p99.jpg");
  });

  it("points at one file per collection, and one per unlisted section", () => {
    expect(downloadFileHref({ kind: "album", id: "a b" })).toBe("/data/downloads/album/a%20b.json");
    expect(downloadFileHref({ kind: "story", id: "s" })).toBe("/data/downloads/story/s.json");
    expect(downloadFileHref({ slug: "Sx3_q-Zk0AbCdEfGhIjKlM" })).toBe("/data/downloads/u/Sx3_q-Zk0AbCdEfGhIjKlM.json");
  });
});
