import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type ImageSource, type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ELEVATION_TILE_URL } from '../../lib/elevation';
import { type LatLon, SG_BOUNDS, SG_REFERENCE } from '../../lib/geo';
import { signalColour } from '../../lib/signalColour';
import { PLACEMENT } from '../../lib/interference';
import { ZONE, type ZoneResult } from '../../lib/zones';
import type { AntennaModel, Sensor } from '../../types';
import { azimuthFromPointer, normAzimuth, resolveAntenna } from '../../lib/antenna';
import { lightStyle, lightSourceIds, installLightBasemap, showBasemap, type Basemap } from './lightBasemap';
export type { Basemap } from './lightBasemap';
import { SignalOverlay } from './SignalOverlay';
import { showBuildings } from './buildingLayer';
import { placeLabels } from './markerLabels';
import type { LinkObjective } from '../../types';

export const ONEMAP_TILE_URL = 'https://www.onemap.gov.sg/maps/tiles/Grey/{z}/{x}/{y}.png';
const ONEMAP_ATTRIBUTION = '©OneMap Singapore ODL v1.0';
const ELEVATION_ATTRIBUTION = '©JAXA, ALOS World 3D-30m (AW3D30)';
// Pan margin beyond Singapore (about 33 km), so a setup near the coast can still be centred in view.
const PAD = 0.3;
const MIN_ZOOM = 10.5;

export interface MapLink { from: LatLon; to: LatLon; kind: 'intended' | 'interference'; tone: string; emphasis: boolean; label?: string }
export interface MapZones {
  result: ZoneResult;
  totalInterference?: boolean;
  placement?: boolean;
  /** Grid corners: north-west, north-east, south-east, south-west. */
  corners: [LatLon, LatLon, LatLon, LatLon];
  objective?: LinkObjective;
  showAll?: boolean;
  /** dBm span of the signal gradient; set for terrain coverage. */
  range?: { lo: number; hi: number };
  outlines: { sensitivity: LatLon[][]; required: LatLon[][]; interference: LatLon[][] };
}
export interface MapView { southWest: LatLon; northEast: LatLon; center: LatLon; width: number; height: number; zoom: number }
export interface SensorMapHandle { fitSensors(): boolean; zoomBy(delta: number): void; panTo(at: LatLon): void; getView(): MapView }
export interface MapSession {
  handledReplacement?: number;
  camera?: { center: LatLon; zoom: number; bearing: number; pitch: number };
}

const RADIO_TOWER = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9M7.8 4.7a6.14 6.14 0 0 0-.8 7.5M16.2 4.8c2 2 2.26 5.11.8 7.47M19.1 1.9a9.96 9.96 0 0 1 0 14.1M9.5 18h5m-6.5 4 4-11 4 11"/><circle cx="12" cy="9" r="2"/></svg>';

const WEDGE_R = 34;
/** Distance of the rotate handle from the sensor, px (the wedge tip). */
const HANDLE_R = WEDGE_R;
/** SVG wedge pointing up (north) spanning the 3 dB beamwidth; rotated by CSS to the azimuth. */
export function wedgePath(beamwidthDeg: number, r = WEDGE_R): string {
  const half = Math.min(180, Math.max(1, beamwidthDeg)) / 2 * Math.PI / 180;
  const c = r + 2;
  const x = (a: number) => (c + r * Math.sin(a)).toFixed(2);
  const y = (a: number) => (c - r * Math.cos(a)).toFixed(2);
  if (half >= Math.PI - 1e-6) return `M${c} ${c - r}A${r} ${r} 0 1 1 ${c} ${c + r}A${r} ${r} 0 1 1 ${c} ${c - r}Z`;
  return `M${c} ${c}L${x(-half)} ${y(-half)}A${r} ${r} 0 ${half * 2 > Math.PI ? 1 : 0} 1 ${x(half)} ${y(half)}Z`;
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const rgb = (hex: string) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** All segments of one outline as a single feature: far fewer features for MapLibre to tile than one per segment. */
const outlineFeature = (lines: LatLon[][], props: Record<string, unknown>) => ({
  type: 'Feature' as const, properties: props, geometry: { type: 'MultiLineString' as const, coordinates: lines.map((line) => line.map((p) => [p.lon, p.lat])) },
});

type ZoneImage = { url: string; coordinates: [[number, number], [number, number], [number, number], [number, number]] };
/** `sent` is the image MapLibre is loading, `shown` the last one it finished; both are object URLs to revoke once replaced. */
interface ZoneImageQueue { loading: boolean; next: ZoneImage | null; timer: number; sent: string | null; shown: string | null }
/** MapLibre does not always report the end of an image update; never let one missed event pin an old layer on screen. */
const ZONE_IMAGE_TIMEOUT_MS = 400;

function pushZoneImage(queue: ZoneImageQueue, source: ImageSource, image: ZoneImage) {
  queue.loading = true;
  queue.sent = image.url;
  window.clearTimeout(queue.timer);
  queue.timer = window.setTimeout(() => settleZoneImage(queue, source), ZONE_IMAGE_TIMEOUT_MS);
  source.updateImage(image);
}

/** Marks the in-flight image as finished and sends the newest queued one, if any. */
function settleZoneImage(queue: ZoneImageQueue, source: ImageSource | undefined) {
  window.clearTimeout(queue.timer);
  queue.loading = false;
  if (queue.sent) {
    if (queue.shown && queue.shown !== queue.sent) URL.revokeObjectURL(queue.shown);
    queue.shown = queue.sent;
    queue.sent = null;
  }
  const next = queue.next;
  queue.next = null;
  if (next && source) pushZoneImage(queue, source, next);
}

/** Drops every pending and shown image, releasing their object URLs. */
function clearZoneImages(queue: ZoneImageQueue) {
  window.clearTimeout(queue.timer);
  for (const url of [queue.next?.url, queue.sent, queue.shown]) if (url) URL.revokeObjectURL(url);
  Object.assign(queue, { loading: false, next: null, sent: null, shown: null });
}

/** Placement "Safe" fill; the legend's .swatch-safe uses the same colour. */
const PLACEMENT_SAFE_RGB = [163, 217, 165];

/** Paints zone classes into an image, north row first (grid row 0 is the south edge). Resolves to an object URL. */
function paintZones(result: ZoneResult, objective: LinkObjective = 'desired', showAll = false, range?: { lo: number; hi: number }, totalInterference = false, placement = false): Promise<string> {
  const width = result.cols + 1;
  const height = result.rows + 1;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // A software canvas: the overlay is filled with putImageData and encoded once, so a GPU-backed canvas only adds a slow readback.
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const image = context.createImageData(width, height);
  // Style lookups are slow; read each token once per paint, never per pixel.
  const [green, yellow, red, mute] = [rgb(token('--green')), rgb(token('--yellow')), rgb(token('--red')), rgb(token('--mute'))];
  const clear = [0, 0, 0, 0], hatch = [...mute, 130], hatchFaint = [...mute, 35];
  const acceptable = [...green, 58], weak = [...yellow, 46], interfered = [...red, 54];
  const recommended = [...green, 95], safe = [...PLACEMENT_SAFE_RGB, 95];
  for (let j = 0; j <= result.rows; j += 1) {
    for (let i = 0; i <= result.cols; i += 1) {
      const node = j * width + i;
      const pixel = ((result.rows - j) * width + i) * 4;
      const cls = result.classes[node];
      const gradient = !placement && range && result.powerDbm && cls !== ZONE.unknown ? signalColour(result.powerDbm[node], range.lo, range.hi) : null;
      const colour = gradient ?? (cls === ZONE.unknown ? (i + j) % 6 < 2 ? hatch : hatchFaint
        : placement ? cls === PLACEMENT.recommended ? recommended : cls === PLACEMENT.safe ? safe : cls === PLACEMENT.marginal ? weak : interfered
        : totalInterference ? result.interference[node] ? interfered : cls === ZONE.weak ? weak : clear : (objective === 'avoidance' || showAll) && result.interference[node] ? interfered : (objective === 'desired' || showAll) && cls === ZONE.acceptable ? acceptable : (objective === 'desired' || showAll) && cls === ZONE.weak ? weak : clear);
      image.data.set(colour, pixel);
    }
  }
  context.putImageData(image, 0, 0);
  // toBlob encodes off the main thread, unlike toDataURL.
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL())));
}

/** A ring belongs to the transmitter nearest its centre; its label says "boresight" when that transmitter is a Sector. */
export function ringIsSector(points: LatLon[], sensors: Sensor[], antennaModels: AntennaModel[]): boolean {
  if (!points.length) return false;
  const lat = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lon = points.reduce((a, p) => a + p.lon, 0) / points.length;
  let best: Sensor | null = null, bestD = Infinity;
  for (const s of sensors) if (s.role === 'tx') { const d = (s.lat - lat) ** 2 + (s.lon - lon) ** 2; if (d < bestD) { best = s; bestD = d; } }
  return !!best && resolveAntenna({ antennaModels }, best).kind !== 'omni';
}

export function SensorMap({ sensors, antennaModels, selectedId, tones, links, zones, rings, basemap, buildings = false, onBasemapFallback, frequencyGhz, handleRef, replacement, mapSession, onSelect, onDrag, onDragEnd, onNudge, onRotate, onView }: {
  /** Sets a sector antenna's azimuth (whole degrees) and stops it tracking. */
  onRotate: (id: string, azimuthDeg: number) => void;
  sensors: Sensor[];
  antennaModels: AntennaModel[];
  selectedId: string | null;
  tones: Record<string, string>;
  links: MapLink[];
  zones: MapZones | null;
  rings: { id: string; points: LatLon[]; label: string }[];
  basemap: Basemap;
  /** Shade building footprints by height (when the model uses them). */
  buildings?: boolean;
  onBasemapFallback: () => void;
  frequencyGhz: number;
  handleRef: React.MutableRefObject<SensorMapHandle | null>;
  replacement: number;
  mapSession: React.MutableRefObject<MapSession>;
  onSelect: (id: string) => void;
  onDrag: (id: string, at: LatLon) => void;
  onDragEnd: (id: string, at: LatLon) => void;
  onNudge: (id: string, dxM: number, dyM: number) => void;
  onView: (view: MapView) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; element: HTMLDivElement; baseClass: string }>());
  const dragging = useRef<string | null>(null);
  const callbacks = useRef({ onSelect, onDrag, onDragEnd, onNudge, onRotate, onView, onBasemapFallback });
  callbacks.current = { onSelect, onDrag, onDragEnd, onNudge, onRotate, onView, onBasemapFallback };
  const sensorsRef = useRef(sensors);
  sensorsRef.current = sensors;
  const modelsRef = useRef(antennaModels);
  modelsRef.current = antennaModels;
  const [loaded, setLoaded] = useState(false);
  // MapLibre aborts (and logs) an image still loading when updateImage is called again,
  // so zone images are applied one at a time and only the newest waiting one is kept.
  const zoneImage = useRef<ZoneImageQueue>({ loading: false, next: null, timer: 0, sent: null, shown: null });
  // Painting resolves asynchronously; only the newest paint may reach the map.
  const zonePaint = useRef(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { camera } = mapSession.current;
    const center = camera?.center ?? SG_REFERENCE;
    const map = new maplibregl.Map({
      container,
      center: [center.lon, center.lat],
      zoom: camera?.zoom ?? 14,
      bearing: camera?.bearing ?? 0,
      pitch: camera?.pitch ?? 0,
      minZoom: Math.min(MIN_ZOOM, camera?.zoom ?? MIN_ZOOM),
      maxZoom: 19,
      maxBounds: [[SG_BOUNDS.minLon - PAD, SG_BOUNDS.minLat - PAD], [SG_BOUNDS.maxLon + PAD, SG_BOUNDS.maxLat + PAD]],
      attributionControl: { compact: false },
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: reduceMotion ? 0 : 300,
      style: {
        version: 8,
        glyphs: lightStyle.glyphs,
        sources: {
          onemap: { type: 'raster', tiles: [ONEMAP_TILE_URL], tileSize: 256, minzoom: 11, maxzoom: 19, bounds: [SG_BOUNDS.minLon, SG_BOUNDS.minLat, SG_BOUNDS.maxLon, SG_BOUNDS.maxLat], attribution: ONEMAP_ATTRIBUTION },
          dem: { type: 'raster-dem', tiles: [ELEVATION_TILE_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 14, bounds: [103.596, 1.1443, 104.4309, 1.4835], attribution: ELEVATION_ATTRIBUTION },
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': token('--canvas') } },
          { id: 'onemap', type: 'raster', source: 'onemap', paint: { 'raster-brightness-max': 0.92 } },
          { id: 'hillshade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': token('--canvas'), 'hillshade-highlight-color': token('--ink') } },
        ],
      },
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    const getView = (): MapView => {
      const b = map.getBounds();
      const c = map.getCenter();
      return {
        southWest: { lat: b.getSouth(), lon: b.getWest() },
        northEast: { lat: b.getNorth(), lon: b.getEast() },
        center: { lat: c.lat, lon: c.lng },
        width: container.clientWidth,
        height: container.clientHeight,
        zoom: map.getZoom(),
      };
    };
    const reportView = () => {
      const view = getView();
      mapSession.current.camera = { center: view.center, zoom: view.zoom, bearing: map.getBearing(), pitch: map.getPitch() };
      callbacks.current.onView(view);
    };
    map.on('load', () => {
      const line = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
      map.addSource('zone-outlines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('links', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'zone-outlines', type: 'line', source: 'zone-outlines', layout: line, paint: {
        'line-width': 1.5, 'line-opacity': ['case', ['get', 'faint'], 0.25, 0.9],
        // Each edge takes its band's colour: the sensitivity, protected-margin and safe bands are all yellow.
        'line-color': ['match', ['get', 'id'], 'sensitivity', token('--yellow'), 'required', token('--green'), token('--red')],
      } });
      map.addLayer({ id: 'links-intended', type: 'line', source: 'links', filter: ['==', ['get', 'kind'], 'intended'], layout: line, paint: {
        'line-width': ['case', ['get', 'emphasis'], 3, 2],
        'line-opacity': ['case', ['get', 'emphasis'], 1, 0.5],
        'line-color': ['match', ['get', 'tone'], 'good', token('--green'), 'warning', token('--yellow'), 'danger', token('--red'), 'safe', token('--blue'), token('--mute')],
      } });
      map.addLayer({ id: 'links-interference', type: 'line', source: 'links', filter: ['==', ['get', 'kind'], 'interference'], layout: line, paint: {
        'line-width': ['case', ['get', 'emphasis'], 2, 1.25], 'line-dasharray': [2, 2], 'line-color': ['match', ['get', 'tone'], 'warning', token('--yellow'), token('--red')],
        'line-opacity': ['case', ['get', 'emphasis'], 0.95, 0.45],
      } });
      map.addSource('range-rings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'range-rings', type: 'line', source: 'range-rings', paint: { 'line-width': 1.5, 'line-dasharray': [4, 3], 'line-color': ['match', ['get', 'id'], 'required', token('--green'), 'interference', token('--red'), token('--blue')] } });
      map.addSource('range-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      setLoaded(true);
      reportView();
    });
    map.on('sourcedata', (event) => {
      if (event.sourceId !== 'zones' || !event.isSourceLoaded) return;
      settleZoneImage(zoneImage.current, map.getSource('zones') as ImageSource | undefined);
    });
    map.on('moveend', reportView);
    map.on('resize', reportView);
    mapRef.current = map;
    handleRef.current = {
      fitSensors() {
        const list = sensorsRef.current;
        if (!list.length || !container.clientWidth || !container.clientHeight) return false;
        const bounds = new maplibregl.LngLatBounds();
        for (const s of list) bounds.extend([s.lon, s.lat]);
        // Marker labels sit up to about 66 px above or below the marker point.
        const defaultPadding = { top: 72, bottom: 72, left: 48, right: 48 };
        const padding = { ...defaultPadding };
        const workspace = container.parentElement;
        if (workspace && !workspace.classList.contains('panels-hidden')) {
          const overlay = (selector: string) => {
            const el = workspace.querySelector<HTMLElement>(selector);
            if (!el || !el.offsetHeight) return null;
            const style = getComputedStyle(el);
            return style.position === 'absolute' && style.visibility !== 'hidden' ? el : null;
          };
          const toolbar = overlay('.map-toolbar');
          const drawer = overlay('.link-budget-drawer');
          if (toolbar) padding.top += toolbar.offsetTop + toolbar.offsetHeight;
          if (drawer) padding.bottom += container.clientHeight - drawer.offsetTop;
          for (const selector of ['.sensor-list-card', '.coverage-legend', '.link-settings-card']) {
            const card = overlay(selector);
            if (card) padding.left = Math.max(padding.left, card.offsetLeft + card.offsetWidth + 48);
          }
          const details = overlay('.selected-sensor-card');
          if (details) padding.right += container.clientWidth - details.offsetLeft;
        }
        // Fall back on any axis where overlays leave too little room for the markers.
        if (padding.top + padding.bottom >= container.clientHeight) {
          padding.top = padding.bottom = Math.min(defaultPadding.top, container.clientHeight / 4);
        }
        if (padding.left + padding.right >= container.clientWidth) {
          padding.left = padding.right = Math.min(defaultPadding.left, container.clientWidth / 4);
        }
        const options = { padding, maxZoom: 16 };
        const fitted = map.cameraForBounds(bounds, options);
        if (fitted?.zoom === undefined || !Number.isFinite(fitted.zoom)) return false;
        // On narrow screens a wide scenario can require a zoom below the usual floor.
        map.setMinZoom(Math.min(MIN_ZOOM, fitted.zoom));
        // Apply the fitted camera immediately so Add reads the destination even before React handles onView.
        map.fitBounds(bounds, { ...options, linear: true, duration: 0 });
        return true;
      },
      getView,
      panTo({ lat, lon }) {
        const center: [number, number] = [lon, lat];
        const { x, y } = map.project(center);
        if (x >= 0 && x <= container.clientWidth && y >= 0 && y <= container.clientHeight) return;
        map.easeTo({ center, duration: reduceMotion ? 0 : 250 });
      },
      zoomBy(delta) { map.easeTo({ zoom: map.getZoom() + delta, duration: reduceMotion ? 0 : 250 }); },
    };
    return () => {
      for (const { marker } of markers.current.values()) marker.remove();
      markers.current.clear();
      handleMarker.current?.marker.remove();
      handleMarker.current = null;
      clearZoneImages(zoneImage.current);
      map.remove();
      mapRef.current = null;
      handleRef.current = null;
    };
  }, [handleRef, mapSession]);

  const hasSensors = sensors.length > 0;
  useEffect(() => {
    if (!loaded || mapSession.current.handledReplacement === replacement) return;
    // Wait for the first sensor on initial load. An empty replacement after a fit has no camera action.
    if (!hasSensors && mapSession.current.handledReplacement === undefined) return;
    // Recheck on renders after an unsuccessful fit, including when overlays close.
    if (!hasSensors || handleRef.current?.fitSensors()) mapSession.current.handledReplacement = replacement;
  });

  // Markers: created once per sensor and updated in place; a marker being dragged keeps its own position.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const live = new Set(sensors.map((s) => s.id));
    for (const [id, { marker }] of markers.current) if (!live.has(id)) { marker.remove(); markers.current.delete(id); }
    for (const sensor of sensors) {
      let entry = markers.current.get(sensor.id);
      if (!entry) {
        const element = document.createElement('div');
        element.tabIndex = 0;
        element.setAttribute('role', 'button');
        element.innerHTML = `${RADIO_TOWER}<span class="sensor-marker-label"></span>`;
        const marker = new maplibregl.Marker({ element, draggable: true, anchor: 'center' }).setLngLat([sensor.lon, sensor.lat]).addTo(map);
        const id = sensor.id;
        element.addEventListener('click', () => callbacks.current.onSelect(id));
        element.addEventListener('keydown', (event) => {
          const step = event.shiftKey ? 10 : 1;
          const delta = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, number[]>)[event.key];
          // The map's own keyboard handler listens on the same container; keep these keys from panning it.
          if (delta) { event.preventDefault(); event.stopPropagation(); callbacks.current.onNudge(id, delta[0], delta[1]); }
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); callbacks.current.onSelect(id); }
        });
        marker.on('dragstart', () => { dragging.current = id; callbacks.current.onSelect(id); });
        marker.on('drag', () => { const p = marker.getLngLat(); callbacks.current.onDrag(id, { lat: p.lat, lon: p.lng }); });
        marker.on('dragend', () => { dragging.current = null; const p = marker.getLngLat(); callbacks.current.onDragEnd(id, { lat: p.lat, lon: p.lng }); });
        // MapLibre's own marker classes position the element; ours are added alongside them.
        entry = { marker, element, baseClass: element.className };
        markers.current.set(sensor.id, entry);
      }
      if (dragging.current !== sensor.id) entry.marker.setLngLat([sensor.lon, sensor.lat]);
      const tone = tones[sensor.id] ?? 'neutral';
      entry.element.className = `${entry.baseClass} sensor-marker role-${sensor.role} tone-${tone}${sensor.id === selectedId ? ' selected' : ''}`;
      entry.element.setAttribute('aria-label', `${sensor.role === 'tx' ? 'Transmitter' : 'Receiver'} ${sensor.name}. Arrow keys move 1 m, Shift with arrows 10 m.`);
      entry.element.setAttribute('aria-pressed', String(sensor.id === selectedId));
      entry.element.querySelector('.sensor-marker-label')!.textContent = sensor.name;
      const antenna = resolveAntenna({ antennaModels }, sensor);
      let wedge = entry.element.querySelector<SVGSVGElement>('.antenna-wedge');
      if (antenna.kind !== 'omni') {
        if (!wedge) {
          wedge = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          wedge.setAttribute('class', 'antenna-wedge');
          wedge.setAttribute('aria-hidden', 'true');
          const size = (WEDGE_R + 2) * 2;
          wedge.setAttribute('width', String(size)); wedge.setAttribute('height', String(size)); wedge.setAttribute('viewBox', `0 0 ${size} ${size}`);
          wedge.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
          entry.element.prepend(wedge);
        }
        wedge.firstElementChild!.setAttribute('d', wedgePath(antenna.beamwidthDeg));
        wedge.dataset.azimuth = String(antenna.azimuthDeg);
        wedge.style.transform = `rotate(${antenna.azimuthDeg - map.getBearing()}deg)`;
      } else wedge?.remove();
    }
  }, [sensors, antennaModels, selectedId, tones, loaded]);

  // Rotate handle: a second, non-draggable Marker at the wedge tip of the selected Sector sensor. Being a separate element,
  // it is never the target of the sensor marker's drag; its pointer events are also stopped before MapLibre's map-drag handlers.
  const handleMarker = useRef<{ marker: Marker; element: HTMLDivElement; id: string } | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const sensor = sensors.find((s) => s.id === selectedId);
    const antenna = sensor ? resolveAntenna({ antennaModels }, sensor) : null;
    if (!sensor || !antenna || antenna.kind === 'omni') { handleMarker.current?.marker.remove(); handleMarker.current = null; return; }
    let entry = handleMarker.current;
    if (entry && entry.id !== sensor.id) { entry.marker.remove(); entry = null; }
    if (!entry) {
      const element = document.createElement('div');
      element.className = 'rotate-handle';
      element.tabIndex = 0;
      element.setAttribute('role', 'slider');
      element.setAttribute('aria-valuemin', '0');
      element.setAttribute('aria-valuemax', '359');
      element.setAttribute('aria-orientation', 'horizontal');
      const id = sensor.id;
      const current = () => sensorsRef.current.find((s) => s.id === id);
      const stop = (event: Event) => event.stopPropagation();
      for (const type of ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'click']) element.addEventListener(type, stop);
      let active = false;
      const rotateTo = (event: PointerEvent) => {
        const s = current();
        if (!s) return;
        const rect = map.getContainer().getBoundingClientRect();
        const p = map.project([s.lon, s.lat]);
        callbacks.current.onRotate(id, azimuthFromPointer(event.clientX - rect.left - p.x, event.clientY - rect.top - p.y, map.getBearing(), event.shiftKey));
      };
      element.addEventListener('pointerdown', (event) => { active = true; element.setPointerCapture(event.pointerId); element.classList.add('active'); event.preventDefault(); element.focus({ preventScroll: true }); });
      element.addEventListener('pointermove', (event) => { if (active) rotateTo(event); });
      const end = (event: PointerEvent) => { if (!active) return; active = false; element.classList.remove('active'); if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId); };
      element.addEventListener('pointerup', end);
      element.addEventListener('pointercancel', end);
      element.addEventListener('keydown', (event) => {
        const s = current();
        const dir = event.key === ']' ? 1 : event.key === '[' ? -1 : 0;
        if (!s || !dir) return;
        event.preventDefault(); event.stopPropagation();
        callbacks.current.onRotate(id, normAzimuth(Math.round(s.antenna.azimuthDeg) + dir * (event.shiftKey ? 1 : 5)));
      });
      entry = { marker: new maplibregl.Marker({ element, anchor: 'center' }).setLngLat([sensor.lon, sensor.lat]).addTo(map), element, id };
      handleMarker.current = entry;
    }
    const place = () => {
      const s = sensorsRef.current.find((x) => x.id === entry!.id);
      if (!s) return;
      const a = (resolveAntenna({ antennaModels: modelsRef.current }, s).azimuthDeg - map.getBearing()) * Math.PI / 180;
      entry!.marker.setOffset([HANDLE_R * Math.sin(a), -HANDLE_R * Math.cos(a)]);
    };
    entry.marker.setLngLat([sensor.lon, sensor.lat]);
    place();
    const az = Math.round(antenna.azimuthDeg);
    entry.element.setAttribute('aria-valuenow', String(az));
    entry.element.setAttribute('aria-valuetext', `${az}°`);
    entry.element.setAttribute('aria-label', `Rotate antenna, azimuth ${az}°`);
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); });
    };
    map.on('rotate', schedule);
    return () => { map.off('rotate', schedule); if (frame) cancelAnimationFrame(frame); };
  }, [sensors, antennaModels, selectedId, loaded]);

  // A rotated map turns the wedges with it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    let frame = 0;
    const turn = () => {
      frame = 0;
      const bearing = map.getBearing();
      for (const entry of markers.current.values()) {
        const wedge = entry.element.querySelector<SVGSVGElement>('.antenna-wedge');
        if (wedge) wedge.style.transform = `rotate(${Number(wedge.dataset.azimuth) - bearing}deg)`;
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(turn); };
    map.on('rotate', schedule);
    return () => { map.off('rotate', schedule); if (frame) cancelAnimationFrame(frame); };
  }, [loaded]);

  // Marker labels: each label sits on the side of its marker with the least collision against neighbours (markers do not move).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const items = sensors.flatMap((s) => {
        const entry = markers.current.get(s.id);
        const label = entry?.element.querySelector<HTMLElement>('.sensor-marker-label');
        if (!entry || !label) return [];
        const p = map.project(entry.marker.getLngLat());
        return [{ id: s.id, x: p.x, y: p.y, width: label.offsetWidth }];
      });
      const sides = placeLabels(items);
      for (const [id, side] of sides) { const el = markers.current.get(id)?.element; if (el && el.dataset.label !== side) el.dataset.label = side; }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
    place();
    map.on('move', schedule);
    return () => { map.off('move', schedule); if (frame) cancelAnimationFrame(frame); };
  }, [sensors, loaded]);

  useEffect(() => {
    const source = mapRef.current?.getSource('links') as GeoJSONSource | undefined;
    if (!loaded || !source) return;
    source.setData({
      type: 'FeatureCollection',
      features: links.map((l) => ({ type: 'Feature', properties: { kind: l.kind, tone: l.tone, emphasis: l.emphasis }, geometry: { type: 'LineString', coordinates: [[l.from.lon, l.from.lat], [l.to.lon, l.to.lat]] } })),
    });
  }, [links, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loaded || !map) return;
    const outlines = map.getSource('zone-outlines') as GeoJSONSource | undefined;
    outlines?.setData({
      type: 'FeatureCollection',
      features: zones && !zones.range ? (['sensitivity', 'required', 'interference'] as const).filter((id) => zones.outlines[id].length).map((id) => outlineFeature(zones.outlines[id], { id, faint: !zones.showAll && !zones.totalInterference && !zones.placement && zones.objective === 'avoidance' && id !== 'interference' })) : [],
    });
    const queue = zoneImage.current;
    const paint = ++zonePaint.current;
    if (!zones) {
      clearZoneImages(queue);
      if (map.getSource('zones')) { map.removeLayer('zones'); map.removeSource('zones'); }
      return;
    }
    const coordinates = zones.corners.map((p) => [p.lon, p.lat]) as [[number, number], [number, number], [number, number], [number, number]];
    void paintZones(zones.result, zones.objective, zones.showAll, zones.range, zones.totalInterference, zones.placement).then((url) => {
      if (paint !== zonePaint.current || mapRef.current !== map) { URL.revokeObjectURL(url); return; }
      const existing = map.getSource('zones') as ImageSource | undefined;
      if (existing) {
        if (queue.loading) { if (queue.next) URL.revokeObjectURL(queue.next.url); queue.next = { url, coordinates }; }
        else pushZoneImage(queue, existing, { url, coordinates });
      } else {
        clearZoneImages(queue);
        queue.loading = true;
        queue.sent = url;
        queue.timer = window.setTimeout(() => settleZoneImage(queue, map.getSource('zones') as ImageSource | undefined), ZONE_IMAGE_TIMEOUT_MS);
        map.addSource('zones', { type: 'image', url, coordinates });
        map.addLayer({ id: 'zones', type: 'raster', source: 'zones', paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } }, 'zone-outlines');
      }
    });
  }, [zones, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loaded || !map) return;
    (map.getSource('range-rings') as GeoJSONSource).setData({ type: 'FeatureCollection', features: rings.map(r => outlineFeature([r.points], { id: r.id })) });
    const labels = rings.map(r => {
      const el = document.createElement('span'); el.className = `range-ring-label ring-${r.id}`; el.textContent = r.label + (ringIsSector(r.points, sensorsRef.current, modelsRef.current) ? ' (boresight)' : '');
      return new maplibregl.Marker({ element: el }).setLngLat([r.points[0].lon, r.points[0].lat]).addTo(map);
    });
    return () => labels.forEach(m => m.remove());
  }, [rings, sensors, loaded]);

  // Distance labels at the midpoint of each labelled link; keyed on text and position so unrelated renders keep them.
  const linkLabels = links.filter((l) => l.label).map((l) => ({ text: l.label!, lon: (l.from.lon + l.to.lon) / 2, lat: (l.from.lat + l.to.lat) / 2, faint: !l.emphasis }));
  const linkLabelKey = linkLabels.map((l) => `${l.lon.toFixed(6)},${l.lat.toFixed(6)},${l.text},${l.faint}`).join(';');
  useEffect(() => {
    const map = mapRef.current;
    if (!loaded || !map) return undefined;
    const markers = linkLabels.map((l) => {
      const el = document.createElement('span'); el.className = `link-distance-label${l.faint ? ' faint' : ''}`; el.textContent = l.text;
      return new maplibregl.Marker({ element: el, offset: [0, -14] }).setLngLat([l.lon, l.lat]).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [linkLabelKey, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loaded || !map) return;
    let failures = 0;
    let fallbackSent = false;
    const fallback = () => {
      if (fallbackSent) return;
      fallbackSent = true;
      showBasemap(map, 'onemap');
      callbacks.current.onBasemapFallback();
    };
    const onError = (event: { sourceId?: string }) => {
      if (event.sourceId && lightSourceIds.includes(event.sourceId) && ++failures >= 3) fallback();
    };
    if (basemap === 'light') {
      map.on('error', onError);
      installLightBasemap(map);
    }
    showBasemap(map, basemap);
    // A failed TileJSON request can emit only one error. Also cover stalled tile requests.
    const timeout = basemap === 'light' ? window.setTimeout(() => {
      if (lightSourceIds.some(id => !map.isSourceLoaded(id))) fallback();
    }, 15000) : undefined;
    return () => { map.off('error', onError); window.clearTimeout(timeout); };
  }, [basemap, loaded]);
  useEffect(() => {
    const map = mapRef.current;
    if (loaded && map) showBuildings(map, buildings);
  }, [buildings, loaded]);
  return <><div ref={containerRef} className="map-canvas" data-placement={zones?.placement || undefined} />{loaded && mapRef.current && <SignalOverlay map={mapRef.current} links={links} frequencyGhz={frequencyGhz} />}</>;
}
