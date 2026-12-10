import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { ELEVATION_ZOOM } from '../../lib/elevation';
import { useBuildingTiles } from './useBuildingTiles';
import { useElevationTiles } from './useElevationTiles';

const { tileArrived } = vi.hoisted(() => ({ tileArrived: vi.fn() }));
vi.mock('./useTileVersion', () => ({ useTileVersion: () => ({ version: 0, tileArrived }) }));

const point = { lat: 1.32, lon: 103.82 };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  tileArrived.mockClear();
});

it.each(['building', 'terrain'] as const)('publishes exhausted %s retries and lets the path request retry', async layer => {
  vi.useFakeTimers();
  const fetchTile = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetchTile);

  let buildings!: ReturnType<typeof useBuildingTiles>;
  let elevation!: ReturnType<typeof useElevationTiles>;
  function Samplers() {
    buildings = useBuildingTiles();
    elevation = useElevationTiles();
    return null;
  }
  renderToStaticMarkup(<Samplers />);
  const request = (retry?: boolean) => layer === 'building'
    ? buildings.ensurePaths([[point, point]], retry)
    : elevation.ensureBox(point, point, ELEVATION_ZOOM, retry);
  const failed = () => layer === 'building'
    ? buildings.buildingAt.isPathFailed?.(point, point)
    : elevation.groundAt.isFailed?.(point);

  request(false);
  await vi.runAllTimersAsync();
  expect(fetchTile).toHaveBeenCalledTimes(4);
  expect(failed()).toBe(true);
  expect(tileArrived).toHaveBeenCalledTimes(1);

  request(false);
  expect(fetchTile).toHaveBeenCalledTimes(4);

  request();
  expect(fetchTile).toHaveBeenCalledTimes(4);

  fetchTile.mockResolvedValueOnce(new Response(null, { status: 404 }));
  request(true);
  expect(failed()).toBe(false);
  expect(fetchTile).toHaveBeenCalledTimes(5);
  await vi.runAllTimersAsync();
  expect(failed()).toBe(false);
  expect(layer === 'building' ? buildings.buildingAt.isPathKnown(point, point) : elevation.groundAt.isPending?.(point)).toBe(layer === 'building');
});
