/**
 * Map tiles: the standard OpenStreetMap raster layer. The visitor's browser requests the tiles
 * from openstreetmap.org, the only third-party request the site makes (docs/architecture.md).
 */
export const TILE_LAYER = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19,
} as const;

/** Marker size in px and the cell size the clustering groups points in. */
export const MARKER_SIZE = 48;
export const CLUSTER_CELL = 64;
/** Clusters closer than this (px) are merged, so markers never stack at maximum zoom. */
export const MERGE_DISTANCE = 16;
/** Zoom used to show one photo (`/map/?photo=<id>`). */
export const PHOTO_ZOOM = 17;
/** Most thumbnails listed in the popup of a cluster that cannot be split further. */
export const POPUP_LIMIT = 12;

/** Link to the map centred on one photo. */
export function mapHref(photoId: string): string {
  return `/map/?photo=${encodeURIComponent(photoId)}`;
}
