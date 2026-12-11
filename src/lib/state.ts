import { DEFAULT_CALCULATOR, DEFAULT_TERRAIN, freshDefaultState, mapForPlacements, workspaceForDistance } from '../data/defaults';
import type { AntennaModel, AntennaPlacement, AppState, CalculatorChannelSettings, CalculatorModelSettings, StandaloneCalculator, LinkInputs, LinkWorkspace, MapScenario, Sensor, TerrainSettings } from '../types';
import { antennaElevationM, isValidPlacement } from './linkGeometry';
import { defaultSensorAntenna, isAntennaModel, isSensorAntenna, MAX_ANTENNA_MODELS, newSectorModel, normAzimuth, OMNI_MODEL_ID } from './antenna';
import { MAX_SENSORS } from './sensors';
import { defaultRejectionMask, isRejectionMask } from './isolation';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

// ---- Schema 2 (web 1.4.0 plan view), read only for migration ----

function readPlacement(value: unknown): AntennaPlacement | undefined {
  if (!isRecord(value)) return undefined;
  const placement = { xM: value.xM, yM: value.yM, aglM: value.aglM } as AntennaPlacement;
  return [placement.xM, placement.yM, placement.aglM].every((n) => typeof n === 'number') && isValidPlacement(placement) ? placement : undefined;
}

function readTerrain(value: unknown): TerrainSettings {
  if (!isRecord(value) || (value.model !== undefined && value.model !== DEFAULT_TERRAIN.model)) return { ...DEFAULT_TERRAIN };
  const number = (n: unknown, fallback: number, valid: (v: number) => boolean) => isFiniteNumber(n) && valid(n) ? n : fallback;
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_TERRAIN.enabled,
    model: DEFAULT_TERRAIN.model,
    offsetM: number(value.offsetM, DEFAULT_TERRAIN.offsetM, () => true),
    reliefScale: number(value.reliefScale, DEFAULT_TERRAIN.reliefScale, (v) => v >= 0),
    contourIntervalM: number(value.contourIntervalM, DEFAULT_TERRAIN.contourIntervalM, (v) => v > 0),
  };
}

/** Pre-1.4.0 scenarios (no workspace) get flat-ground geometry that reproduces their saved distance. */
function readWorkspace(value: unknown, legacyDistanceM: number): LinkWorkspace {
  const fallback = workspaceForDistance(legacyDistanceM);
  if (!isRecord(value)) return fallback;
  const tx = readPlacement(value.tx);
  const rx = readPlacement(value.rx);
  if (!tx || !rx) return fallback;
  return { tx, rx, terrain: readTerrain(value.terrain) };
}

/**
 * A plan-view link becomes two map sensors with terrain elevation off. Each sensor's height above
 * ground takes its old total elevation, so the 3D separation and every result stay as saved. If
 * a total was below 0 (a negative 1.4.0 elevation offset), both shift up by the same amount:
 * heights above ground stay valid and the vertical difference is unchanged.
 */
function migrateWorkspace(ws: LinkWorkspace, inputs: LinkInputs): MapScenario {
  const txTotal = antennaElevationM(ws.terrain, ws.tx);
  const rxTotal = antennaElevationM(ws.terrain, ws.rx);
  const lift = -Math.min(0, txTotal, rxTotal);
  const at = (p: AntennaPlacement, total: number) => ({ ...p, aglM: total + lift });
  return { ...mapForPlacements(inputs, at(ws.tx, txTotal), at(ws.rx, rxTotal), false), propagationModel: 'terrain' };
}

// ---- Schema 3 ----

const SENSOR_NUMBERS = ['lat', 'lon', 'aglM', 'gainDbi', 'cableLossDb', 'powerDbm', 'sensitivityDbm', 'fadeMarginTargetDb', 'interferenceThresholdDbm'] as const;

function readDesired(value: unknown): Sensor['desiredTxIds'] | undefined {
  if (value === 'auto') return 'auto';
  if (Array.isArray(value) && value.every((id) => typeof id === 'string')) return value;
  return undefined;
}

const inRange = (v: unknown, lo: number, hi: number): v is number => isFiniteNumber(v) && v >= lo && v <= hi;

/** The interim per-sensor format of this branch: kind plus shape fields on the sensor. */
function isFlatAntenna(v: Record<string, unknown>): boolean {
  return (v.kind === 'omni' || v.kind === 'sector') && isFiniteNumber(v.azimuthDeg) && inRange(v.beamwidthDeg, 1, 180) && inRange(v.frontToBackDb, 0, 60)
    && (v.verticalBeamwidthDeg === undefined || inRange(v.verticalBeamwidthDeg, 1, 90)) && (v.downtiltDeg === undefined || inRange(v.downtiltDeg, -20, 45))
    && (v.aimAtId === undefined || v.aimAtId === null || typeof v.aimAtId === 'string');
}

/** A sensor's antenna: current format, the interim flat format (a Sector becomes a library model, reused when identical), or default when absent. Undefined rejects. */
function readSensorAntenna(value: unknown, gainDbi: number, models: AntennaModel[]): Sensor['antenna'] | undefined {
  if (value === undefined) return defaultSensorAntenna();
  if (!isRecord(value)) return undefined;
  if ('kind' in value) {
    if (!isFlatAntenna(value)) return undefined;
    const azimuthDeg = normAzimuth(value.azimuthDeg as number);
    const downtiltDeg = (value.downtiltDeg as number | undefined) ?? 0;
    const aimAtId = (value.aimAtId as string | null | undefined) ?? null;
    if (value.kind === 'omni') return defaultSensorAntenna();
    const shape = { beamwidthDeg: value.beamwidthDeg as number, verticalBeamwidthDeg: (value.verticalBeamwidthDeg as number | undefined) ?? 10, frontToBackDb: value.frontToBackDb as number };
    let model = models.find((m) => m.kind === 'sector' && m.gainDbi === gainDbi && m.beamwidthDeg === shape.beamwidthDeg && m.verticalBeamwidthDeg === shape.verticalBeamwidthDeg && m.frontToBackDb === shape.frontToBackDb);
    if (!model) {
      if (models.length >= MAX_ANTENNA_MODELS) return undefined;
      model = { ...newSectorModel(models), ...shape, gainDbi };
      models.push(model);
    }
    return { modelId: model.id, azimuthDeg, downtiltDeg, aimAtId };
  }
  if (!isSensorAntenna(value)) return undefined;
  return { modelId: value.modelId, azimuthDeg: normAzimuth(value.azimuthDeg), downtiltDeg: value.downtiltDeg, aimAtId: value.aimAtId };
}

function readSensor(value: unknown, models: AntennaModel[]): Sensor | undefined {
  if (!isRecord(value)) return undefined;
  const { id, name, role } = value;
  const desiredTxIds = 'desiredTxIds' in value
    ? readDesired(value.desiredTxIds)
    : typeof value.intendedTxId !== 'string' ? undefined : value.intendedTxId && value.intendedTxId !== 'auto' ? [value.intendedTxId] : 'auto';
  if (typeof id !== 'string' || !id || typeof name !== 'string' || (role !== 'tx' && role !== 'rx') || !desiredTxIds) return undefined;
  if (!SENSOR_NUMBERS.every((key) => isFiniteNumber(value[key]))) return undefined;
  const sensor = Object.fromEntries(['id', 'name', 'role', ...SENSOR_NUMBERS].map((key) => [key, value[key]])) as unknown as Sensor;
  sensor.desiredTxIds = desiredTxIds;
  const valid = Math.abs(sensor.lat) <= 90 && Math.abs(sensor.lon) <= 180 && sensor.aglM >= 0 && sensor.cableLossDb >= 0 && sensor.fadeMarginTargetDb >= 0;
  if (value.objective !== undefined && !['default', 'desired', 'avoidance'].includes(value.objective as string)) return undefined;
  sensor.objective = value.objective as Sensor['objective'] ?? 'default';
  if (value.protectionMarginDb !== undefined && value.protectionMarginDb !== 'default' && (!isFiniteNumber(value.protectionMarginDb) || value.protectionMarginDb < 0)) return undefined;
  if (value.requiredCiDb !== undefined && (!isFiniteNumber(value.requiredCiDb) || value.requiredCiDb < 0)) return undefined;
  sensor.protectionMarginDb = value.protectionMarginDb as Sensor['protectionMarginDb'] ?? 'default';
  sensor.requiredCiDb = value.requiredCiDb as number ?? 10;
  if (value.frequencyGhz !== undefined && value.frequencyGhz !== 'default' && (!isFiniteNumber(value.frequencyGhz) || value.frequencyGhz <= 0)) return undefined;
  if (value.bandwidthMhz !== undefined && (!isFiniteNumber(value.bandwidthMhz) || value.bandwidthMhz <= 0)) return undefined;
  if (value.acrDb !== undefined && (!isFiniteNumber(value.acrDb) || value.acrDb < 0)) return undefined;
  if (value.rejectionMask !== undefined && !isRejectionMask(value.rejectionMask)) return undefined;
  sensor.frequencyGhz = value.frequencyGhz as Sensor['frequencyGhz'] ?? 'default';
  if (value.noiseFigureDb !== undefined) {
    if (!isFiniteNumber(value.noiseFigureDb) || value.noiseFigureDb < 0) return undefined;
    sensor.noiseFigureDb = value.noiseFigureDb;
  }
  sensor.bandwidthMhz = value.bandwidthMhz as number ?? 20;
  sensor.acrDb = value.acrDb as number ?? 30;
  if (value.polarization !== undefined && !['V', 'H', 'RHCP', 'LHCP'].includes(value.polarization as string)) return undefined;
  sensor.polarization = value.polarization as Sensor['polarization'] ?? 'V';
  if (value.mount !== undefined && value.mount !== 'roof' && value.mount !== 'street') return undefined;
  sensor.mount = value.mount as Sensor['mount'] ?? 'roof';
  const antenna = readSensorAntenna(value.antenna, sensor.gainDbi, models);
  if (!antenna) return undefined;
  sensor.antenna = antenna;
  sensor.rejectionMask = isRejectionMask(value.rejectionMask) ? value.rejectionMask.map(s => ({ ...s })) : defaultRejectionMask();
  return valid ? sensor : undefined;
}

/** Strict: any invalid sensor rejects the whole map. */
function readMap(value: unknown): MapScenario | undefined {
  if (!isRecord(value) || !Array.isArray(value.sensors) || value.sensors.length > MAX_SENSORS || typeof value.useTerrainElevation !== 'boolean') return undefined;
  if (value.propagationModel !== undefined && !['terrain', 'free-space'].includes(value.propagationModel as string)) return undefined;
  if (value.defaultObjective !== undefined && !['desired', 'avoidance'].includes(value.defaultObjective as string)) return undefined;
  if (value.protectionMarginDb !== undefined && (!isFiniteNumber(value.protectionMarginDb) || value.protectionMarginDb < 0)) return undefined;
  if (value.aggregateInterference !== undefined && !['objective', 'always', 'never'].includes(value.aggregateInterference as string)) return undefined;
  if (value.rejectionModel !== undefined && !['simple', 'mask'].includes(value.rejectionModel as string)) return undefined;
  if (value.crossPolarDiscriminationDb !== undefined && (!isFiniteNumber(value.crossPolarDiscriminationDb) || value.crossPolarDiscriminationDb < 0)) return undefined;
  if (value.buildings !== undefined && typeof value.buildings !== 'boolean') return undefined;
  if (value.antennaModels !== undefined && (!Array.isArray(value.antennaModels) || value.antennaModels.length > MAX_ANTENNA_MODELS)) return undefined;
  const antennaModels: AntennaModel[] = [];
  for (const m of (value.antennaModels as unknown[] | undefined) ?? []) {
    if (!isAntennaModel(m) || m.id === OMNI_MODEL_ID || antennaModels.some((x) => x.id === m.id)) return undefined;
    antennaModels.push({ id: m.id, name: m.name, kind: m.kind, gainDbi: m.gainDbi, beamwidthDeg: m.beamwidthDeg, verticalBeamwidthDeg: m.verticalBeamwidthDeg, frontToBackDb: m.frontToBackDb,
      ...(m.pattern ? { pattern: { horizontal: m.pattern.horizontal.map(([a, l]): [number, number] => [a, l]).sort((a, b) => a[0] - b[0]),
        vertical: m.pattern.vertical.map(([a, l]): [number, number] => [a, l]).sort((a, b) => a[0] - b[0]) } } : {}) });
  }
  const sensors = value.sensors.map((s) => readSensor(s, antennaModels));
  if (sensors.some((s) => !s)) return undefined;
  const list = sensors as Sensor[];
  if (new Set(list.map((s) => s.id)).size !== list.length) return undefined;
  const ids = new Set(list.map((s) => s.id));
  const txIds = new Set(list.filter((s) => s.role === 'tx').map((s) => s.id));
  return {
    antennaModels,
    sensors: list.map((sensor) => {
      const { modelId, aimAtId: aim } = sensor.antenna;
      const antenna = { ...sensor.antenna,
        modelId: modelId === OMNI_MODEL_ID || antennaModels.some((m) => m.id === modelId) ? modelId : OMNI_MODEL_ID,
        aimAtId: aim !== null && aim !== sensor.id && ids.has(aim) ? aim : null };
      const s = { ...sensor, antenna };
      if (s.desiredTxIds === 'auto') return s;
      const desiredTxIds = [...new Set(s.desiredTxIds.filter((id) => txIds.has(id)))];
      return { ...s, desiredTxIds: desiredTxIds.length ? desiredTxIds : 'auto' };
    }),
    selectedId: typeof value.selectedId === 'string' && ids.has(value.selectedId) ? value.selectedId : null,
    zonesForRxId: typeof value.zonesForRxId === 'string' && ids.has(value.zonesForRxId) ? value.zonesForRxId : 'auto',
    useTerrainElevation: value.useTerrainElevation,
    propagationModel: value.propagationModel as MapScenario['propagationModel'] ?? 'terrain',
    defaultObjective: value.defaultObjective as MapScenario['defaultObjective'] ?? 'desired',
    protectionMarginDb: value.protectionMarginDb as number ?? 3,
    aggregateInterference: value.aggregateInterference as MapScenario['aggregateInterference'] ?? 'objective',
    rejectionModel: value.rejectionModel as MapScenario['rejectionModel'] ?? 'simple',
    crossPolarDiscriminationDb: value.crossPolarDiscriminationDb as number ?? 15,
    buildings: value.buildings as boolean ?? false,
  };
}

function readCalculatorChannel(value: unknown): CalculatorChannelSettings {
  const channel = isRecord(value) ? value : {};
  const defaults = DEFAULT_CALCULATOR.channel;
  const mask = Array.isArray(channel.rejectionMask) ? Array.from(channel.rejectionMask) : undefined;
  const positive = (value: unknown, fallback: number) => isFiniteNumber(value) && value > 0 ? value : fallback;
  const nonnegative = (value: unknown, fallback: number) => isFiniteNumber(value) && value >= 0 ? value : fallback;
  const centre = (value: unknown) => isFiniteNumber(value) && value > 0 ? value : 'default';
  const polarization = (value: unknown, fallback: Sensor['polarization']) =>
    value === 'V' || value === 'H' || value === 'RHCP' || value === 'LHCP' ? value : fallback;
  return {
    enabled: typeof channel.enabled === 'boolean' ? channel.enabled : defaults.enabled,
    txCentreMhz: centre(channel.txCentreMhz),
    rxCentreMhz: centre(channel.rxCentreMhz),
    txBandwidthMhz: positive(channel.txBandwidthMhz, defaults.txBandwidthMhz),
    rxBandwidthMhz: positive(channel.rxBandwidthMhz, defaults.rxBandwidthMhz),
    rejectionModel: channel.rejectionModel === 'mask' ? 'mask' : defaults.rejectionModel,
    acrDb: nonnegative(channel.acrDb, defaults.acrDb),
    rejectionMask: isRejectionMask(mask)
      ? mask.map(({ offsetMhz, rejectionDb }) => ({ offsetMhz, rejectionDb }))
      : defaultRejectionMask(),
    txPolarization: polarization(channel.txPolarization, defaults.txPolarization),
    rxPolarization: polarization(channel.rxPolarization, defaults.rxPolarization),
    xpdDb: nonnegative(channel.xpdDb, defaults.xpdDb),
  };
}

function readCalculatorSettings(c: Record<string, unknown>): CalculatorModelSettings {
  return {
    channel: readCalculatorChannel(c.channel),
    protectionMarginDb: isFiniteNumber(c.protectionMarginDb) && c.protectionMarginDb >= 0 ? c.protectionMarginDb : DEFAULT_CALCULATOR.protectionMarginDb,
    bandwidthMhz: isFiniteNumber(c.bandwidthMhz) && c.bandwidthMhz > 0 ? c.bandwidthMhz : DEFAULT_CALCULATOR.bandwidthMhz,
    noiseFigureDb: isFiniteNumber(c.noiseFigureDb) && c.noiseFigureDb >= 0 ? c.noiseFigureDb : DEFAULT_CALCULATOR.noiseFigureDb,
    eirpLimitEnabled: typeof c.eirpLimitEnabled === 'boolean' ? c.eirpLimitEnabled : DEFAULT_CALCULATOR.eirpLimitEnabled,
    eirpLimitDbm: isFiniteNumber(c.eirpLimitDbm) ? c.eirpLimitDbm : DEFAULT_CALCULATOR.eirpLimitDbm,
  };
}

function readSnapshotSource(value: unknown): StandaloneCalculator['source'] {
  if (!isRecord(value) || typeof value.pairName !== 'string' || typeof value.pulledAt !== 'string'
    || !Number.isFinite(Date.parse(value.pulledAt)) || !isFiniteNumber(value.derivedLossDb)) return undefined;
  return {
    pairName: value.pairName, pulledAt: value.pulledAt, derivedLossDb: value.derivedLossDb,
    ...(typeof value.txId === 'string' && typeof value.rxId === 'string' && isFiniteNumber(value.frequencyGhz)
      ? { txId: value.txId, rxId: value.rxId, frequencyGhz: value.frequencyGhz } : {}),
  };
}

function readStandaloneInputs(value: unknown, fallback: LinkInputs): LinkInputs {
  const inputs = { ...fallback };
  if (isRecord(value)) {
    for (const [key, defaultValue] of Object.entries(fallback)) {
      const saved = value[key];
      if (typeof defaultValue === 'string' ? typeof saved === 'string' : isFiniteNumber(saved)) {
        Object.assign(inputs, { [key]: saved });
      }
    }
  }
  return inputs;
}

export function normalizeState(saved?: unknown): AppState {
  const defaults = freshDefaultState();
  if (!isRecord(saved)) return defaults;
  const s = saved as Partial<AppState> & { workspace?: unknown };
  const inputs = { ...defaults.inputs, ...s.inputs };
  const map = 'map' in s ? readMap(s.map) ?? defaults.map : migrateWorkspace(readWorkspace(s.workspace, inputs.distanceM), inputs);
  const c: Record<string, unknown> = isRecord(saved.calculator) ? saved.calculator : {};
  const calculator = readCalculatorSettings(c);
  const standalone = saved.schemaVersion === 11 && isRecord(c.standalone) ? c.standalone : undefined;
  const linkObjective = s.linkObjective === 'avoidance' ? 'avoidance' : 'desired';
  const source = readSnapshotSource(standalone?.source);
  return {
    schemaVersion: 11,
    calculator: {
      ...calculator,
      standalone: {
        ...(standalone ? readCalculatorSettings(standalone) : readCalculatorSettings(c)),
        inputs: readStandaloneInputs(standalone?.inputs, inputs),
        objective: standalone ? (standalone.objective === 'avoidance' ? 'avoidance' : 'desired') : linkObjective,
        ...(source ? { source } : {}),
      },
    },
    linkObjective,
    inputs,
    distanceSweep: { ...defaults.distanceSweep, ...s.distanceSweep },
    gainSweep: { ...defaults.gainSweep, ...s.gainSweep },
    placements: Array.isArray(s.placements) ? s.placements : defaults.placements,
    map,
  };
}

/** For JSON import: null rejects the file. Saves without a map migrate; a present map must be valid. */
export function validateImport(raw: unknown): AppState | null {
  if (!isRecord(raw) || !isRecord(raw.inputs) || !isRecord(raw.distanceSweep) || !isRecord(raw.gainSweep) || !Array.isArray(raw.placements)) return null;
  if ('map' in raw && !readMap(raw.map)) return null;
  return normalizeState(raw);
}
