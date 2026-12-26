import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { dataPaths } from "@/lib/data-paths";
import * as en from "@/i18n/en";
import { fill } from "@/i18n/format";
import { thumbnailUrl } from "@/lib/media";
import { clusterPoints, clustersWithin, type Cluster, type ViewBounds } from "@/lib/map/cluster";
import {
  CLUSTER_CELL,
  MARKER_SIZE,
  MERGE_DISTANCE,
  PHOTO_ZOOM,
  POPUP_LIMIT,
  TILE_LAYER,
} from "@/lib/map/config";
import { decodeMapRecords, type MapPoint } from "@/lib/map/records";
import { resolveAlt } from "@/lib/grid/item";
import { fetchJson } from "@/scripts/fetch-json";
import "@/styles/map.scss";
import { escapeHtml } from "@/lib/html";
import { photoHref } from "@/lib/photo/href";

/**
 * The map page: fetches `/data/map.json`, shows photos as thumbnail markers and re-clusters them
 * (grid clustering, see lib/map/cluster.ts) whenever the zoom changes. Only the markers inside the
 * viewport, padded by half its size, exist as DOM; panning adds and removes the ones that come
 * into or leave that window.
 */

/** How much of the viewport's size is added on each side, so panning shows markers at once. */
const VIEW_PADDING = 0.5;

const container = document.getElementById("map");
const errorElement = document.getElementById("map-error");

/** The right edge of the rail that lies over the map, in px; 0 on mobile, where there is none. */
function railEdge(): number {
  return document.querySelector(".rail")?.getBoundingClientRect().right ?? 0;
}

/** Room to keep free around markers, so that none of them ends up under the rail. */
function clearPadding(): { paddingTopLeft: L.Point; paddingBottomRight: L.Point } {
  return {
    paddingTopLeft: L.point(railEdge() + MARKER_SIZE, MARKER_SIZE),
    paddingBottomRight: L.point(MARKER_SIZE, MARKER_SIZE),
  };
}

const altOf = (point: MapPoint): string => resolveAlt(point.item);

function markerIcon(cluster: Cluster<MapPoint>, highlighted: boolean): L.DivIcon {
  const count = cluster.points.length;
  const { newest } = cluster;
  const badge =
    count > 1 ? `<span class="map-count" aria-hidden="true">${count}</span>` : "";
  return L.divIcon({
    className: highlighted ? "map-marker is-highlighted" : "map-marker",
    iconSize: [MARKER_SIZE, MARKER_SIZE],
    html:
      `<span class="map-thumb" style="--bg:#${escapeHtml(newest.item.color)}">` +
      `<img src="${escapeHtml(thumbnailUrl(newest.item))}" alt="" width="${MARKER_SIZE}" height="${MARKER_SIZE}" decoding="async">` +
      `</span>${badge}`,
  });
}

function markerLabel(cluster: Cluster<MapPoint>): string {
  const alt = altOf(cluster.newest);
  const count = cluster.points.length;
  return count === 1
    ? fill(en.map.markerPhoto, { alt })
    : fill(en.map.markerCluster, { count: String(count), alt });
}

/**
 * Popup for photos that zooming cannot separate: POPUP_LIMIT thumbnails as links, and a button
 * that adds the next POPUP_LIMIT until every photo of the spot is listed. `resize` runs after the
 * list grew, so the popup follows its content.
 */
function popupContent(cluster: Cluster<MapPoint>, resize: () => void): HTMLElement {
  const root = document.createElement("div");
  const title = document.createElement("p");
  title.className = "map-popup-title";
  title.textContent = fill(en.map.popupTitle, { count: String(cluster.points.length) });
  const list = document.createElement("ul");
  list.className = "map-popup-list";
  const more = document.createElement("button");
  more.type = "button";
  more.className = "map-popup-more";
  let shown = 0;

  function showNext(): void {
    const batch = cluster.points.slice(shown, shown + POPUP_LIMIT);
    let first: HTMLAnchorElement | undefined;
    for (const point of batch) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = photoHref(point.id);
      link.style.setProperty("--bg", `#${point.item.color}`);
      const image = document.createElement("img");
      image.src = thumbnailUrl(point.item);
      image.alt = altOf(point);
      image.width = 56;
      image.height = 56;
      link.append(image);
      item.append(link);
      list.append(item);
      first ??= link;
    }
    const wasEmpty = shown === 0;
    shown += batch.length;
    const remaining = cluster.points.length - shown;
    more.hidden = remaining <= 0;
    more.textContent = fill(en.map.popupMore, {
      count: String(Math.min(POPUP_LIMIT, remaining)),
    });
    resize();
    // Keyboard and screen reader users land on what was just added, not on a vanished button.
    if (!wasEmpty) first?.focus();
  }

  more.addEventListener("click", showNext);
  showNext();
  root.append(title, list, more);
  return root;
}

function start(element: HTMLElement, points: MapPoint[]): void {
  element.hidden = false;
  const highlightId = new URLSearchParams(location.search).get("photo") ?? "";
  const highlighted = points.find((point) => point.id === highlightId);
  // The highlighted photo is never part of a cluster, so its marker is always visible.
  const clustered = points.filter((point) => point !== highlighted);

  const map = L.map(element, { maxZoom: TILE_LAYER.maxZoom, keyboard: true });
  L.tileLayer(TILE_LAYER.url, {
    attribution: TILE_LAYER.attribution,
    maxZoom: TILE_LAYER.maxZoom,
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  /** The highlighted photo's marker: independent of zoom and viewport, so it is added once. */
  const highlightLayer = L.layerGroup().addTo(map);
  /** The clusters of `clusterZoom` and the markers that exist for the visible ones. */
  let clusters: Cluster<MapPoint>[] = [];
  let clusterZoom = Number.NaN;
  const shown = new Map<Cluster<MapPoint>, L.Marker>();

  function addMarker(
    cluster: Cluster<MapPoint>,
    isHighlighted: boolean,
    into: L.LayerGroup,
  ): L.Marker {
    const marker = L.marker([cluster.lat, cluster.lon], {
      icon: markerIcon(cluster, isHighlighted),
      keyboard: true,
      zIndexOffset: isHighlighted ? 1000 : 0,
      autoPanOnFocus: false, // it knows nothing of the rail; see the focus listener below
    });
    marker.on("click", () => onMarkerClick(cluster));
    marker.addTo(into);
    const icon = marker.getElement();
    icon?.setAttribute("aria-label", markerLabel(cluster));
    icon?.addEventListener("focus", () => {
      if (icon.matches(":focus-visible")) map.panInside(marker.getLatLng(), clearPadding());
    });
    return marker;
  }

  function onMarkerClick(cluster: Cluster<MapPoint>): void {
    if (cluster.points.length === 1) {
      location.assign(photoHref(cluster.newest.id));
      return;
    }
    const [south, west, north, east] = cluster.bounds;
    const bounds = L.latLngBounds([south, west], [north, east]);
    const padding = clearPadding();
    const target = Math.min(
      map.getBoundsZoom(bounds, false, padding.paddingTopLeft.add(padding.paddingBottomRight)),
      TILE_LAYER.maxZoom,
    );
    if (cluster.identical || target <= map.getZoom()) {
      const popup = L.popup({
        maxWidth: 280,
        autoPanPaddingTopLeft: [railEdge() + 5, 5],
      }).setLatLng([cluster.lat, cluster.lon]);
      popup.setContent(popupContent(cluster, () => popup.update())).openOn(map);
      return;
    }
    map.fitBounds(bounds, { maxZoom: TILE_LAYER.maxZoom, ...padding });
  }

  function paddedView(): ViewBounds {
    const bounds = map.getBounds().pad(VIEW_PADDING);
    return {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    };
  }

  /** Clusters again when the zoom changed, then markers for what is in view and no others. */
  function render(): void {
    const zoom = map.getZoom();
    if (zoom !== clusterZoom) {
      clusters = clusterPoints(clustered, zoom, CLUSTER_CELL, MERGE_DISTANCE);
      clusterZoom = zoom;
      layer.clearLayers();
      shown.clear();
    }
    const visible = new Set(clustersWithin(clusters, paddedView()));
    for (const [cluster, marker] of shown) {
      if (visible.has(cluster)) continue;
      layer.removeLayer(marker);
      shown.delete(cluster);
    }
    for (const cluster of visible) {
      if (!shown.has(cluster)) shown.set(cluster, addMarker(cluster, false, layer));
    }
  }

  if (highlighted) {
    const [single] = clusterPoints([highlighted], PHOTO_ZOOM, CLUSTER_CELL);
    if (single) addMarker(single, true, highlightLayer);
  }

  if (highlighted) {
    map.setView([highlighted.lat, highlighted.lon], PHOTO_ZOOM);
  } else {
    const bounds = L.latLngBounds(
      points.map((point): L.LatLngTuple => [point.lat, point.lon]),
    );
    map.fitBounds(bounds, { ...clearPadding(), maxZoom: PHOTO_ZOOM });
  }
  render();
  // Also fires after every zoom, so one listener covers panning and zooming.
  map.on("moveend", render);
}

function fail(): void {
  if (errorElement) errorElement.hidden = false;
}

if (container) {
  fetchJson(dataPaths.map, decodeMapRecords)
    .then((points) => {
      if (points.length === 0) throw new Error("no points");
      start(container, points);
    })
    .catch(fail);
}
