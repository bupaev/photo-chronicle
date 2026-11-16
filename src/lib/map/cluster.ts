/** Grid-based clustering on projected pixel positions. Pure; Leaflet is not involved. */

export type ClusterPoint = {
  id: string;
  lat: number;
  lon: number;
  /** Local time, sortable as text; the newest point represents its cluster. */
  takenAt: string;
};

export type Cluster<T extends ClusterPoint> = {
  /** Members in input order. */
  points: T[];
  /** The newest member; ties go to the smaller id. */
  newest: T;
  /** Mean position of the members. */
  lat: number;
  lon: number;
  /** `[south, west, north, east]`. */
  bounds: [number, number, number, number];
  /** True when every member has the same coordinates (zooming cannot separate them). */
  identical: boolean;
};

const TILE_SIZE = 256;
const MAX_LATITUDE = 85.0511287798;

/** Web Mercator pixel position of a coordinate on the world map at an integer or fractional zoom. */
export function project(
  lat: number,
  lon: number,
  zoom: number,
): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clamped = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

function isNewer(candidate: ClusterPoint, current: ClusterPoint): boolean {
  if (candidate.takenAt !== current.takenAt) return candidate.takenAt > current.takenAt;
  return candidate.id < current.id;
}

/**
 * Groups points whose projected positions at `zoom` fall into the same `cellSize` pixel cell.
 * Clusters come in the order their first member appears in the input.
 */
export function clusterPoints<T extends ClusterPoint>(
  points: readonly T[],
  zoom: number,
  cellSize: number,
): Cluster<T>[] {
  const cells = new Map<string, T[]>();
  for (const point of points) {
    const { x, y } = project(point.lat, point.lon, zoom);
    const key = `${Math.floor(x / cellSize)}:${Math.floor(y / cellSize)}`;
    const cell = cells.get(key);
    if (cell) cell.push(point);
    else cells.set(key, [point]);
  }
  return [...cells.values()].map((members) => buildCluster(members));
}

function buildCluster<T extends ClusterPoint>(members: T[]): Cluster<T> {
  const [first, ...rest] = members;
  if (!first) throw new Error("A cluster needs at least one point");
  let newest = first;
  let south = first.lat;
  let north = first.lat;
  let west = first.lon;
  let east = first.lon;
  let latSum = first.lat;
  let lonSum = first.lon;
  for (const point of rest) {
    if (isNewer(point, newest)) newest = point;
    south = Math.min(south, point.lat);
    north = Math.max(north, point.lat);
    west = Math.min(west, point.lon);
    east = Math.max(east, point.lon);
    latSum += point.lat;
    lonSum += point.lon;
  }
  return {
    points: members,
    newest,
    lat: latSum / members.length,
    lon: lonSum / members.length,
    bounds: [south, west, north, east],
    identical: south === north && west === east,
  };
}
