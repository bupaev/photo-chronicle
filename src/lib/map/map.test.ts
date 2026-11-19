import { describe, expect, it } from "vitest";
import type { Photo } from "@/lib/schema";
import {
  clusterPoints,
  clustersWithin,
  mergeNearby,
  project,
  type Cluster,
  type ClusterPoint,
} from "./cluster";
import { decodeMapRecord, decodeMapRecords, MAP_RECORD_LENGTH } from "./records";
import { toMapRecord } from "@/lib/build/map-record";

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
    kind: "photo",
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
    people: [],
    visibility: "public",
    visibilityReasons: [],
    thumbhash: "YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw==",
    sourceHash: "a".repeat(64),
    download: { width: 4096, height: 2731, path: "2026/p1.full.3f9a1c72.jpg", bytes: 1 },
    variants: {
      avif: [{ width: 400, height: 267, path: "2026/p1.w400.3f9a1c72.avif", bytes: 1 }],
      jpeg: { width: 2048, height: 1365, path: "2026/p1.w2048.3f9a1c72.jpg", bytes: 1 },
    },
  };

  it("skips photos without coordinates", () => {
    expect(toMapRecord({ ...photo, gps: undefined })).toBeNull();
  });

  it("keeps the wire order: the grid tuple, then latitude and longitude", () => {
    expect(MAP_RECORD_LENGTH).toBe(11);
    const record = toMapRecord(photo);
    expect(record).toHaveLength(11);
    expect(record?.slice(0, 2)).toEqual(["p1", 4096]);
    expect(record?.slice(9)).toEqual([52.520824, 13.409406]);
  });

  it("still decodes a record of the previous release, whose tuple has no duration", () => {
    const legacy = [...(toMapRecord(photo) ?? [])];
    legacy.splice(8, 1);
    expect(legacy).toHaveLength(10);
    expect(decodeMapRecord(legacy)).toEqual(decodeMapRecord(toMapRecord(photo)));
    expect(decodeMapRecord(legacy.slice(0, 9))).toBeNull();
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
      decodeMapRecords([record, [...(record ?? []).slice(0, 8), 95, 0]]),
    ).toHaveLength(1);
  });

  it("treats a file that is not a list, or decodes to nothing, as an error", () => {
    expect(() => decodeMapRecords({})).toThrow();
    expect(() => decodeMapRecords([[1, 2]])).toThrow();
    expect(decodeMapRecords([])).toEqual([]);
  });
});

describe("overlapping markers", () => {
  // Two photos 6 px apart at zoom 19 that a 64 px grid still puts in different cells.
  const near = (): ClusterPoint[] => {
    const base = project(52.5, 13.4, 19);
    const lonAt = (x: number) => (x / (256 * 2 ** 19)) * 360 - 180;
    // Put the pair astride a cell border.
    const border = Math.ceil(base.x / 64) * 64;
    const lat = 52.5;
    return [point("a", lat, lonAt(border - 3)), point("b", lat, lonAt(border + 3))];
  };

  it("are split by the grid alone", () => {
    expect(clusterPoints(near(), 19, 64)).toHaveLength(2);
  });

  it("form one cluster when merged by distance", () => {
    const clusters = clusterPoints(near(), 19, 64, 16);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.points.map((p) => p.id)).toEqual(["a", "b"]);
    expect(clusters[0]?.identical).toBe(false);
  });

  it("merge transitively but leave distant photos alone", () => {
    const base = project(52.5, 13.4, 19);
    const lonAt = (x: number) => (x / (256 * 2 ** 19)) * 360 - 180;
    const row = [0, 10, 20, 200].map((dx, index) =>
      point(String(index), 52.5, lonAt(base.x + dx)),
    );
    const clusters = mergeNearby(clusterPoints(row, 19, 1), 19, 16);
    expect(clusters.map((cluster) => cluster.points.length).sort()).toEqual([1, 3]);
  });
});

/** A deterministic generator (mulberry32), so the samples are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Photos around five hubs, the way a travelling photographer's library looks. */
function samplePoints(count: number): ClusterPoint[] {
  const random = seeded(7);
  const hubs: [number, number][] = [
    [52.52, 13.4],
    [38.72, -9.14],
    [48.85, 2.35],
    [40.7, -74],
    [35.68, 139.7],
  ];
  return Array.from({ length: count }, (_, index) => {
    const [lat, lon] = hubs[index % hubs.length] ?? [0, 0];
    return {
      id: `p${index}`,
      lat: lat + (random() - 0.5) * 0.4,
      lon: lon + (random() - 0.5) * 0.6,
      takenAt: `2026-01-${String(1 + (index % 28)).padStart(2, "0")}T10:00`,
    };
  });
}

/** The merging step as it was written first: every pair of clusters is compared. */
function mergeNearbyQuadratic<T extends ClusterPoint>(
  clusters: readonly Cluster<T>[],
  zoom: number,
  distance: number,
): T[][] {
  const parent = clusters.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root] ?? root;
    parent[index] = root;
    return root;
  };
  const centres = clusters.map((cluster) => project(cluster.lat, cluster.lon, zoom));
  for (let a = 0; a < clusters.length; a++) {
    for (let b = a + 1; b < clusters.length; b++) {
      const from = centres[a];
      const to = centres[b];
      if (!from || !to || Math.hypot(from.x - to.x, from.y - to.y) >= distance) continue;
      parent[find(b)] = find(a);
    }
  }
  const groups = new Map<number, T[]>();
  clusters.forEach((cluster, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), ...cluster.points]);
  });
  return [...groups.values()];
}

describe("merging neighbours at scale", () => {
  it("merges exactly the clusters the all-pairs comparison merged", () => {
    const points = samplePoints(1500);
    for (const zoom of [6, 10, 13, 15, 17, 19]) {
      const cells = clusterPoints(points, zoom, 64);
      const expected = mergeNearbyQuadratic(cells, zoom, 16).map((members) =>
        members.map((member) => member.id),
      );
      const actual = mergeNearby(cells, zoom, 16).map((cluster) =>
        cluster.points.map((member) => member.id),
      );
      expect(actual, `zoom ${zoom}`).toEqual(expected);
    }
  });

  it("merges a chain of clusters that touch one another, wherever the grid cuts it", () => {
    const chain = Array.from({ length: 12 }, (_, index) => point(`c${index}`, 52.5, 13.4 + index * 0.0000025));
    for (const zoom of [18, 19]) {
      const cells = clusterPoints(chain, zoom, 4);
      expect(cells.length).toBeGreaterThan(1);
      expect(mergeNearby(cells, zoom, 16)).toHaveLength(1);
    }
  });

  it("clusters 10,000 photos at every zoom within a generous time bound", () => {
    const points = samplePoints(10_000);
    for (const zoom of [4, 12, 16, 19]) {
      const started = performance.now();
      const clusters = clusterPoints(points, zoom, 64, 16);
      const elapsed = performance.now() - started;
      expect(clusters.flatMap((cluster) => cluster.points)).toHaveLength(10_000);
      // About 15 ms when linear; the all-pairs version took over 500 ms at the highest zooms.
      expect(elapsed, `zoom ${zoom}`).toBeLessThan(200);
    }
  });
});

describe("clusters in view", () => {
  it("keeps the clusters whose centre is inside the bounds", () => {
    const clusters = clusterPoints(
      [point("in", 52.5, 13.4), point("north", 60, 13.4), point("west", 52.5, -40)],
      12,
      64,
    );
    const view = { south: 50, west: 10, north: 55, east: 16 };
    expect(clustersWithin(clusters, view).map((cluster) => cluster.newest.id)).toEqual(["in"]);
    expect(clustersWithin(clusters, { south: -90, west: -180, north: 90, east: 180 })).toHaveLength(3);
  });
});
