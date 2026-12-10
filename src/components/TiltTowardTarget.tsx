import { useId } from 'react';
import { elevationDeg, isDowntiltDeg, MAX_DOWNTILT_DEG, MIN_DOWNTILT_DEG } from '../lib/antenna';
import { buildingsOf } from '../lib/buildings';
import type { GroundAt } from '../lib/elevation';
import { horizontalDistanceM } from '../lib/geo';
import { pairElevationsM } from '../lib/sensors';
import type { Sensor } from '../types';

const degrees = (value: number) => `${String(value).replace('-', '−')}°`;

export const downtiltError = (value: number) => isDowntiltDeg(value) ? undefined
  : `Downtilt must be between ${degrees(MIN_DOWNTILT_DEG)} and ${degrees(MAX_DOWNTILT_DEG)}.`;

function heightIssue(sensor: Sensor, groundAt: GroundAt, useTerrain: boolean) {
  const buildingAt = buildingsOf(groundAt);
  if (useTerrain) {
    if (groundAt.isFailed?.(sensor)) return 'Terrain height failed to load';
    if (groundAt.isPending?.(sensor)) return 'Terrain height is loading';
    if (!Number.isFinite(groundAt(sensor))) return 'Terrain height is unavailable';
  }
  if (buildingAt && sensor.mount === 'roof') {
    if (buildingAt.isPathFailed?.(sensor, sensor)) return 'Building height failed to load';
    if (buildingAt.isKnown?.(sensor) === false) return 'Building height is loading';
  }
}

export function TiltTowardTarget({ sensor, target, groundAt, useTerrain, onTilt }: {
  sensor: Sensor; target: Sensor; groundAt: GroundAt; useTerrain: boolean; onTilt: (value: number) => void;
}) {
  const issueId = useId();
  const horizontalM = horizontalDistanceM(sensor, target);
  const issue = horizontalM === 0 ? 'Antennas are at the same position'
    : heightIssue(sensor, groundAt, useTerrain) ?? heightIssue(target, groundAt, useTerrain);
  if (issue) return <div>
    <button type="button" className="ghost" disabled aria-describedby={issueId} title={`${issue}.`}>Tilt toward target</button>
    <p className="field-note" id={issueId}>{issue}.</p>
  </div>;

  const { tx, rx } = pairElevationsM(sensor, target, groundAt, useTerrain);
  const rounded = Math.round(-elevationDeg(tx, rx, horizontalM) * 10) / 10;
  const tilt = Math.max(MIN_DOWNTILT_DEG, Math.min(MAX_DOWNTILT_DEG, rounded));
  const clamped = tilt !== rounded;
  const help = `Sets downtilt to ${degrees(tilt)}. This updates downtilt once: moving either sensor later keeps this tilt.`;
  return <div>
    <button type="button" className="ghost" title={help} onClick={() => onTilt(tilt)}>Tilt toward target</button>
    {clamped && <p className="field-note">Clamped to {degrees(tilt)} when applied.</p>}
  </div>;
}
