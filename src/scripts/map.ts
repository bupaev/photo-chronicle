import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { en } from "@/i18n/en";
import { fill } from "@/i18n/format";
import { thumbnailUrl } from "@/lib/media";
import { clusterPoints, type Cluster } from "@/lib/map/cluster";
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
 * (grid clustering, see lib/map/cluster.ts) whenever the zoom changes.
 */

const container = document.getElementById("map");
const errorElement = document.getElementById("map-error");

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

  function addMarker(cluster: Cluster<MapPoint>, isHighlighted: boolean): void {
    const marker = L.marker([cluster.lat, cluster.lon], {
      icon: markerIcon(cluster, isHighlighted),
      keyboard: true,
      zIndexOffset: isHighlighted ? 1000 : 0,
    });
    marker.on("click", () => onMarkerClick(cluster));
    marker.addTo(layer);
    marker.getElement()?.setAttribute("aria-label", markerLabel(cluster));
  }

  function onMarkerClick(cluster: Cluster<MapPoint>): void {
    if (cluster.points.length === 1) {
      location.assign(photoHref(cluster.newest.id));
      return;
    }
    const [south, west, north, east] = cluster.bounds;
    const bounds = L.latLngBounds([south, west], [north, east]);
    const target = Math.min(map.getBoundsZoom(bounds), TILE_LAYER.maxZoom);
    if (cluster.identical || target <= map.getZoom()) {
      const popup = L.popup({ maxWidth: 280 }).setLatLng([cluster.lat, cluster.lon]);
      popup.setContent(popupContent(cluster, () => popup.update())).openOn(map);
      return;
    }
    map.fitBounds(bounds, {
      maxZoom: TILE_LAYER.maxZoom,
      padding: [MARKER_SIZE, MARKER_SIZE],
    });
  }

  function render(): void {
    layer.clearLayers();
    for (const cluster of clusterPoints(
      clustered,
      map.getZoom(),
      CLUSTER_CELL,
      MERGE_DISTANCE,
    )) {
      addMarker(cluster, false);
    }
    if (highlighted) {
      const [single] = clusterPoints([highlighted], map.getZoom(), CLUSTER_CELL);
      if (single) addMarker(single, true);
    }
  }

  if (highlighted) {
    map.setView([highlighted.lat, highlighted.lon], PHOTO_ZOOM);
  } else {
    const bounds = L.latLngBounds(
      points.map((point): L.LatLngTuple => [point.lat, point.lon]),
    );
    map.fitBounds(bounds, { padding: [MARKER_SIZE, MARKER_SIZE], maxZoom: PHOTO_ZOOM });
  }
  render();
  map.on("zoomend", render);
}

function fail(): void {
  if (errorElement) errorElement.hidden = false;
}

if (container) {
  fetchJson("/data/map.json", decodeMapRecords)
    .then((points) => {
      if (points.length === 0) throw new Error("no points");
      start(container, points);
    })
    .catch(fail);
}
