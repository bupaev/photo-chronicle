import { describe, expect, it } from "vitest";
import { resolveVideoTakenAt, zoneOffsetMs } from "./video-taken-at.ts";
import type { TakenAtInput } from "./video-taken-at.ts";

const NOW = new Date("2026-11-18T12:00:00Z");
const base: TakenAtInput = { fileName: "clip.mp4", neighbours: [], now: NOW };
const take = (input: Partial<TakenAtInput>) => resolveVideoTakenAt({ ...base, ...input });

describe("resolveVideoTakenAt", () => {
  it("keeps a capture field with a zone as written", () => {
    expect(take({ creationDate: "2026:01:12 14:34:00+01:00", createDate: "2026:01:12 13:34:00" })).toEqual({
      takenAt: "2026-01-12T14:34:00",
      utcOffset: "+01:00",
      warnings: [],
    });
  });

  it("takes the wall time of Lightroom and derives the offset from the UTC instant", () => {
    expect(
      take({ lightroomWall: "2026-01-12T14:58:58.028", createDate: "2026:01:12 13:58:58" }),
    ).toEqual({ takenAt: "2026-01-12T14:58:58", utcOffset: "+01:00", warnings: [] });
    expect(
      take({ lightroomWall: "2026-07-12T05:00:00", createDate: "2026:07:12 12:00:00" })?.utcOffset,
    ).toBe("-07:00");
    expect(
      take({ lightroomWall: "2026-01-12T19:15:00", createDate: "2026:01:12 13:30:00" })?.utcOffset,
    ).toBe("+05:45");
  });

  it("ignores a Lightroom capture time equal to the UTC instant (Lightroom's default for a video)", () => {
    const neighbours = [{ takenAt: "2026-01-12T14:38:19", utcOffset: "+01:00" }];
    expect(
      take({ lightroomWall: "2026-01-12T13:34:01", createDate: "2026:01:12 13:34:01", neighbours }),
    ).toEqual({ takenAt: "2026-01-12T14:34:01", utcOffset: "+01:00", warnings: [] });
    expect(
      take({ lightroomWall: "2026-01-12T13:34:01", createDate: "2026:01:12 13:34:01" }),
    ).toMatchObject({ takenAt: "2026-01-12T14:34:01", utcOffset: "+01:00" });
  });

  it("takes Lightroom's wall time with the nearest photo's offset when the file has no instant", () => {
    const result = take({
      lightroomWall: "2026-03-29T10:00:00",
      neighbours: [{ takenAt: "2026-03-29T09:50:00", utcOffset: "+02:00" }],
    });
    expect(result).toEqual({ takenAt: "2026-03-29T10:00:00", utcOffset: "+02:00", warnings: [] });
    expect(take({ lightroomWall: "2026-03-29T10:00:00" })?.utcOffset).toBeNull();
  });

  it("uses the nearest photo's offset for a UTC instant", () => {
    const neighbours = [
      { takenAt: "2026-01-12T09:00:00", utcOffset: "+00:00" },
      { takenAt: "2026-01-12T14:30:00", utcOffset: "+01:00" },
      { takenAt: "2026-01-12T14:40:00", utcOffset: null },
    ];
    expect(take({ createDate: "2026:01:12 13:34:00", neighbours })).toEqual({
      takenAt: "2026-01-12T14:34:00",
      utcOffset: "+01:00",
      warnings: [],
    });
  });

  it("falls back to the owner's zone with a warning", () => {
    const result = take({ createDate: "2026:01:12 13:34:00" });
    expect(result).toMatchObject({ takenAt: "2026-01-12T14:34:00", utcOffset: "+01:00" });
    expect(result?.warnings).toHaveLength(1);
  });

  it("rolls the year over: a New Year's Eve instant is New Year in Berlin", () => {
    expect(take({ createDate: "2025:12:31 23:30:00" })).toMatchObject({
      takenAt: "2026-01-01T00:30:00",
      utcOffset: "+01:00",
    });
    expect(take({ createDate: "2026:01:01 00:30:00", neighbours: [{ takenAt: "2025-12-31T17:00:00", utcOffset: "-06:00" }] })).toMatchObject({
      takenAt: "2025-12-31T18:30:00",
      utcOffset: "-06:00",
    });
  });

  it("follows the daylight saving change of the owner's zone", () => {
    expect(take({ createDate: "2026:03:29 00:30:00" })).toMatchObject({ takenAt: "2026-03-29T01:30:00", utcOffset: "+01:00" });
    expect(take({ createDate: "2026:03:29 01:30:00" })).toMatchObject({ takenAt: "2026-03-29T03:30:00", utcOffset: "+02:00" });
    expect(take({ createDate: "2026:10:25 00:30:00" })).toMatchObject({ takenAt: "2026-10-25T02:30:00", utcOffset: "+02:00" });
    expect(take({ createDate: "2026:10:25 01:30:00" })).toMatchObject({ takenAt: "2026-10-25T02:30:00", utcOffset: "+01:00" });
  });

  it("rejects zero, pre-1990 and future dates, and falls to the file name date", () => {
    for (const createDate of ["0000:00:00 00:00:00", "1989:12:31 23:59:59", "2027:01:01 00:00:00", "1904:01:01 00:00:00"]) {
      expect(take({ createDate })).toBeNull();
    }
    expect(take({ createDate: "0000:00:00 00:00:00", fileName: "20260112-clip.mp4" })).toEqual({
      takenAt: "2026-01-12T00:00:00",
      utcOffset: null,
      warnings: expect.arrayContaining([expect.stringContaining("file name")]),
    });
    expect(take({ lightroomWall: "2999-01-01T00:00:00" })).toBeNull();
  });

  it("gives the same answer whatever TZ the machine runs in", () => {
    const before = process.env["TZ"];
    try {
      const answers = ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Europe/Berlin"].map((zone) => {
        process.env["TZ"] = zone;
        return JSON.stringify([
          take({ createDate: "2025:12:31 23:30:00" }),
          take({ createDate: "2026:03:29 01:30:00" }),
          take({ lightroomWall: "2026-01-12T14:58:58", createDate: "2026:01:12 13:58:58" }),
        ]);
      });
      expect(new Set(answers).size).toBe(1);
    } finally {
      if (before === undefined) delete process.env["TZ"];
      else process.env["TZ"] = before;
    }
  });

  it("reads the owner's zone from Intl", () => {
    expect(zoneOffsetMs("Europe/Berlin", Date.UTC(2026, 6, 1))).toBe(2 * 3_600_000);
    expect(zoneOffsetMs("Europe/Berlin", Date.UTC(2026, 0, 1))).toBe(3_600_000);
    expect(zoneOffsetMs("UTC", Date.UTC(2026, 0, 1))).toBe(0);
    expect(zoneOffsetMs("Asia/Kolkata", Date.UTC(2026, 0, 1))).toBe(19_800_000);
  });
});
