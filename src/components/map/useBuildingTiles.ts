import { useTileVersion } from './useTileVersion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BUILDING_BOUNDS, BUILDING_TILE_URL, BUILDING_ZOOM, buildingPathTiles, createBuildingSampler, type BuildingLookup, type BuildingTile } from '../../lib/buildings';
import { elevationRetryDelayMs, tilePixel } from '../../lib/elevation';
import type { LatLon } from '../../lib/geo';

export type BuildingStatus = 'idle' | 'loading' | 'ready' | 'offline';
const MAX_TILES_PER_REQUEST = 96;

const tileBounds = new Map<number, { nw: ReturnType<typeof tilePixel>; se: ReturnType<typeof tilePixel> }>();

function insideBounds(z: number, x: number, y: number) {
  let bounds = tileBounds.get(z);
  if (!bounds) {
    bounds = {
      nw: tilePixel({ lat: BUILDING_BOUNDS.maxLat, lon: BUILDING_BOUNDS.minLon }, z),
      se: tilePixel({ lat: BUILDING_BOUNDS.minLat, lon: BUILDING_BOUNDS.maxLon }, z),
    };
    tileBounds.set(z, bounds);
  }
  const { nw, se } = bounds;
  return x >= nw.x && x <= se.x && y >= nw.y && y <= se.y;
}

/** A 404 is a tile with no buildings: the build script writes only tiles that hold some. */
async function fetchTile(z: number, x: number, y: number): Promise<BuildingTile | 'empty'> {
  const response = await fetch(BUILDING_TILE_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)));
  if (response.status === 404) return 'empty';
  if (!response.ok) throw new Error(`Building tile ${z}/${x}/${y}: HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(256, 256);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D canvas for building decoding');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { z, x, y, data: context.getImageData(0, 0, 256, 256).data };
}

/**
 * Building-height tiles fetched on demand and cached for the session. Until a tile arrives its
 * buildings read as absent; `version` changes as tiles arrive so consumers recompute.
 */
export function useBuildingTiles() {
  const cache = useRef(new Map<string, BuildingTile | 'empty' | 'pending'>());
  const inFlight = useRef(0);
  const { version, tileArrived } = useTileVersion();
  const [status, setStatus] = useState<BuildingStatus>('idle');
  const failures = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => { pending.forEach(clearTimeout); pending.clear(); };
  }, []);

  const lookup: BuildingLookup = useCallback((z, x, y) => {
    const entry = cache.current.get(`${z}/${x}/${y}`);
    if (entry === undefined && !insideBounds(z, x, y)) return 'empty';
    return entry === 'pending' ? undefined : entry;
  }, []);

  const fetchWithRetry = useCallback((z: number, x: number, y: number, key: string, attempt: number) => {
    const settle = () => {
      inFlight.current -= 1;
      setStatus(failures.current.size ? 'offline' : inFlight.current ? 'loading' : 'ready');
    };
    fetchTile(z, x, y)
      .then((tile) => {
        cache.current.set(key, tile);
        failures.current.delete(key);
        tileArrived();
        settle();
      })
      .catch(() => {
        const delay = elevationRetryDelayMs(attempt + 1);
        if (delay !== null) {
          // Keep the cache pending and count the tile in flight during backoff.
          const timer = setTimeout(() => {
            timers.current.delete(timer);
            fetchWithRetry(z, x, y, key, attempt + 1);
          }, delay);
          timers.current.add(timer);
          return;
        }
        cache.current.delete(key);
        failures.current.add(key);
        tileArrived();
        settle();
      });
  }, [tileArrived]);

  const load = useCallback((tiles: Iterable<string>, retryFailed?: boolean) => {
    for (const key of tiles) {
      if (cache.current.has(key) || (failures.current.has(key) && retryFailed === false)) continue;
      const [z, x, y] = key.split('/').map(Number);
      if (!insideBounds(z, x, y)) { cache.current.set(key, 'empty'); continue; }
      if (failures.current.has(key)) {
        // A workspace refresh keeps its existing offline notice until the tile recovers.
        if (retryFailed) failures.current.delete(key);
        tileArrived();
      }
      cache.current.set(key, 'pending');
      inFlight.current += 1;
      setStatus(failures.current.size ? 'offline' : 'loading');
      fetchWithRetry(z, x, y, key, 0);
    }
  }, [fetchWithRetry, tileArrived]);

  /** Tiles along each segment (and under single points), at the source zoom. */
  const ensurePaths = useCallback((segments: [LatLon, LatLon][], retryFailed?: boolean) => {
    const keys = new Set<string>();
    for (const [a, b] of segments) {
      for (const { x, y } of buildingPathTiles(a, b)) keys.add(`${BUILDING_ZOOM}/${x}/${y}`);
    }
    load(keys, retryFailed);
  }, [load]);

  /** Every tile covering a lat/lon box at zoom z, skipped when it would exceed the request cap. */
  const ensureBox = useCallback((southWest: LatLon, northEast: LatLon, z: number) => {
    const a = tilePixel({ lat: northEast.lat, lon: southWest.lon }, z);
    const b = tilePixel({ lat: southWest.lat, lon: northEast.lon }, z);
    if ((b.x - a.x + 1) * (b.y - a.y + 1) > MAX_TILES_PER_REQUEST) return false;
    const keys: string[] = [];
    for (let x = a.x; x <= b.x; x += 1) for (let y = a.y; y <= b.y; y += 1) keys.push(`${z}/${x}/${y}`);
    load(keys);
    return true;
  }, [load]);

  // version is a dependency on purpose: a new function identity tells consumers tiles changed.
  const buildingAt = useMemo(() => Object.assign(createBuildingSampler(lookup, BUILDING_ZOOM), {
    isPathFailed: (a: LatLon, b: LatLon) => buildingPathTiles(a, b).some(({ x, y }) => {
      const key = `${BUILDING_ZOOM}/${x}/${y}`;
      return failures.current.has(key) && cache.current.get(key) !== 'pending';
    }),
  }), [lookup, version]);
  const samplerAt = useCallback((z: number) => createBuildingSampler(lookup, z), [lookup, version]);

  return { buildingAt, samplerAt, ensurePaths, ensureBox, version, status };
}

export type BuildingTiles = ReturnType<typeof useBuildingTiles>;
