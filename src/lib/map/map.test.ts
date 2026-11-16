import { describe, expect, it } from "vitest";
import type { Photo } from "@/lib/schema";
import { clusterPoints, project, type ClusterPoint } from "./cluster";
import { decodeMapRecord, decodeMapRecords, toMapRecord } from "./records";

const point = (
  id: string,
  lat: number,
  lon: number,
  takenAt = "2026-01-01T10:00",
): ClusterPoint => ({
  id,
  lat,
  lon,
  takenAt,
});

describe("project", () => {
  it("puts the origin in the middle of the world", () => {
    const { x, y } = project(0, 0, 0);
    expect(x).toBeCloseTo(128);
    expect(y).toBeCloseTo(128);
  });

  it("doubles with every zoom level", () => {
    const a = project(52.5, 13.4, 3);
    const b = project(52.5, 13.4, 4);
    expect(b.x).toBeCloseTo(a.x * 2);
    expect(b.y).toBeCloseTo(a.y * 2);
  });

  it("clamps the poles", () => {
    expect(Number.isFinite(project(90, 0, 2).y)).toBe(true);
    expect(project(-90, 0, 2).y).toBeGreaterThan(project(60, 0, 2).y);
  });
});

describe("clusterPoints", () => {
  it("returns nothing for no points", () => {
    expect(clusterPoints([], 5, 64)).toEqual([]);
  });

  it("groups points in the same cell and keeps the others apart", () => {
    const clusters = clusterPoints(
      [point("a", 52.5, 13.4), point("b", 52.5001, 13.4001), point("c", 48.85, 2.35)],
      10,
      64,
    );
    expect(clusters.map((cluster) => cluster.points.map((p) => p.id))).toEqual([
      ["a", "b"],
      ["c"],
    ]);
  });

  it("splits a cluster when zooming in", () => {
    const points = [point("a", 52.5, 13.4), point("b", 52.501, 13.402)];
    expect(clusterPoints(points, 8, 64)).toHaveLength(1);
    expect(clusterPoints(points, 19, 64)).toHaveLength(2);
  });

  it("shows the newest photo, ties to the smaller id", () => {
    const [cluster] = clusterPoints(
      [
        point("a", 52.5, 13.4, "2026-01-01T10:00"),
        point("c", 52.5, 13.4, "2026-03-01T10:00"),
        point("b", 52.5, 13.4, "2026-03-01T10:00"),
      ],
      12,
      64,
    );
    expect(cluster?.newest.id).toBe("b");
  });

  it("reports the mean position and the bounds", () => {
    const [cluster] = clusterPoints(
      [point("a", 10, 20), point("b", 10.002, 20.004)],
      3,
      64,
    );
    expect(cluster?.lat).toBeCloseTo(10.001);
    expect(cluster?.lon).toBeCloseTo(20.002);
    expect(cluster?.bounds).toEqual([10, 20, 10.002, 20.004]);
    expect(cluster?.identical).toBe(false);
  });

  it("flags identical coordinates", () => {
    const [cluster] = clusterPoints([point("a", 1, 2), point("b", 1, 2)], 19, 64);
    expect(cluster?.identical).toBe(true);
  });

  it("treats a single point as an identical one-member cluster", () => {
    const [cluster] = clusterPoints([point("a", 1, 2)], 19, 64);
    expect(cluster?.points).toHaveLength(1);
    expect(cluster?.identical).toBe(true);
  });

  it("keeps every point exactly once", () => {
    const points = Array.from({ length: 50 }, (_, index) =>
      point(`p${index}`, 50 + index * 0.01, 10 + index * 0.013),
    );
    for (const zoom of [2, 6, 10, 14]) {
      const clusters = clusterPoints(points, zoom, 64);
      expect(clusters.flatMap((cluster) => cluster.points)).toHaveLength(50);
    }
  });
});

describe("map records", () => {
  const photo: Photo = {
    id: "p1",
    file: "x/P1.jpg",
    albumId: null,
    width: 4096,
    height: 2731,
    aspectRatio: 1.5,
    takenAt: "2026-09-10T16:24:10",
    utcOffset: null,
    tags: [],
    gps: { lat: 52.5208241, lon: 13.4094061 },
    thumbhash: "YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw==",
    sourceHash: "a".repeat(64),
    variants: {
      avif: [{ width: 400, height: 267, path: "2026/p1.w400.3f9a1c72.avif", bytes: 1 }],
      jpeg: { width: 2048, height: 1365, path: "2026/p1.w2048.3f9a1c72.jpg", bytes: 1 },
    },
  };

  it("skips photos without coordinates", () => {
    const { gps: _gps, ...withoutGps } = photo;
    expect(toMapRecord(withoutGps)).toBeNull();
  });

  it("round-trips with rounded coordinates", () => {
    const record = toMapRecord(photo);
    const point = decodeMapRecord(JSON.parse(JSON.stringify(record)));
    expect(point?.id).toBe("p1");
    expect(point?.lat).toBe(52.520824);
    expect(point?.lon).toBe(13.409406);
    expect(point?.takenAt).toBe("2026-09-10T16:24");
  });

  it("drops malformed records", () => {
    expect(decodeMapRecord([1, 2])).toBeNull();
    const record = toMapRecord(photo);
    expect(
      decodeMapRecords([record, [...(record ?? []).slice(0, 7), 95, 0]]),
    ).toHaveLength(1);
    expect(decodeMapRecords({})).toEqual([]);
  });
});
