import { frequencyRejectionDb, polarizationMismatchDb } from './isolation';
import type { CalculatorSettings, LinkInputs, LinkObjective, MapScenario, ScreeningStatus, Sensor } from '../types';
import { buildingsOf } from './buildings';
import type { GroundAt } from './elevation';
import { toLatLon, toLocalM } from './geo';
import { pairVerdict, rankInterferers, type ReceiverAssessment } from './interference';
import { radialSearchEnd, solveTxAlongBearing } from './linkGeometry';
import { applyAimTracking, findModel, OMNI_MODEL_ID, ZERO_PATTERN_LOSS } from './antenna';
import { effectiveObjective, evaluatePairs, groundOf, pairElevationsM, pairLinkInputs, pairPropagation, receiverSummary, resolveDesiredTxs, separationM, type PairResult } from './sensors';

/** The part of the app state the active link reads and writes. */
export interface LinkState { inputs: LinkInputs; map: MapScenario }

export type Pair = { tx: Sensor; rx: Sensor };

export function linkedObjective(map: MapScenario, rx: Sensor, displayedPair: PairResult | undefined): LinkObjective {
  return displayedPair?.intended === false ? 'avoidance' : effectiveObjective(map, rx);
}

export function linkedStatus(pair: Pair, displayedPair: PairResult | undefined, assessment: ReceiverAssessment, objective: LinkObjective, fallback: ScreeningStatus): ScreeningStatus {
  if (objective === 'avoidance') return displayedPair ? pairVerdict(displayedPair, pair.rx, assessment.marginDb) : 'Invalid input';
  return assessment.links.find(link => link.txId === pair.tx.id)?.status ?? fallback;
}

/** Keep a transmitter active across edits. Pair scope includes interferers. */
export interface LinkPin { rxId: string; txId: string; scope?: 'pair' }

export function pinForEdit(map: MapScenario, groundAt: GroundAt, pair: Pair | null, scope?: LinkPin['scope']): LinkPin | null {
  if (!pair) return null;
  const { tx, rx } = pair;
  return { rxId: rx.id, txId: tx.id, scope: scope ?? (resolveDesiredTxs(map, rx, groundAt).length === 0 ? 'pair' : undefined) };
}

const receivers = (map: MapScenario) => map.sensors.filter((s) => s.role === 'rx');
const nearest = (from: Sensor, candidates: Sensor[], map: MapScenario, groundAt: GroundAt) => candidates.reduce<Sensor | null>((best, s) =>
  !best || separationM(from, s, groundAt, map.useTerrainElevation) < separationM(from, best, groundAt, map.useTerrainElevation) ? s : best, null);
const servedBy = (map: MapScenario, txId: string, groundAt: GroundAt) => receivers(map).filter((rx) => resolveDesiredTxs(map, rx, groundAt).some((tx) => tx.id === txId));

/**
 * The link the Calculator, sweeps and placements show: the selected receiver's strongest desired pair or interferer,
 * else the selected transmitter's nearest served (or comparison) receiver, else the first receiver's pair.
 */
export function activePair(map: MapScenario, groundAt: GroundAt, shared: LinkInputs, pin: LinkPin | null = null, pairs?: PairResult[]): Pair | null {
  const selected = map.sensors.find((s) => s.id === map.selectedId);
  const strongestTx = (rx: Sensor) => {
    // Pair-scoped pins can inspect any pair; desired-link pins remain in the desired set.
    const candidates = pin?.scope === 'pair' ? map.sensors.filter(s => s.role === 'tx') : resolveDesiredTxs(map, rx, groundAt);
    const pinned = pin?.rxId === rx.id ? candidates.find((s) => s.id === pin.txId) : undefined;
    if (pinned) return pinned;
    const evaluated = pairs ?? evaluatePairs({
      ...map, sensors: map.sensors.filter((s) => s.role === 'tx' || s.id === rx.id),
    }, shared, groundAt);
    const { links } = receiverSummary(evaluated, rx.id);
    const best = links.find((l) => l.elevationKnown) ?? links[0]
      ?? (rx.id === selected?.id ? rankInterferers(evaluated, rx.id).known[0] : undefined);
    return map.sensors.find((s) => s.id === best?.txId);
  };
  if (pin?.scope === 'pair' && (!selected || selected.id === pin.txId || selected.id === pin.rxId)) {
    const tx = map.sensors.find(s => s.id === pin.txId && s.role === 'tx');
    const rx = map.sensors.find(s => s.id === pin.rxId && s.role === 'rx');
    if (tx && rx) return { tx, rx };
  }
  if (selected?.role === 'rx') {
    const tx = strongestTx(selected) ?? nearest(selected, map.sensors.filter(s => s.role === 'tx'), map, groundAt);
    return tx ? { tx, rx: selected } : null;
  }
  if (selected?.role === 'tx') {
    const rx = nearest(selected, servedBy(map, selected.id, groundAt), map, groundAt) ?? nearest(selected, receivers(map), map, groundAt);
    if (rx) return { tx: selected, rx };
  }
  for (const rx of receivers(map)) {
    const tx = strongestTx(rx);
    if (tx) return { tx, rx };
  }
  return null;
}

/** Whose receiver settings a transmitter's range zones use. */
export function zoneReceiver(map: MapScenario, txId: string, groundAt: GroundAt): { rx: Sensor; reason: 'linked' | 'nearest' } | null {
  const tx = map.sensors.find((s) => s.id === txId);
  if (!tx) return null;
  const selected = receivers(map).find(rx => rx.id === map.selectedId);
  if (selected) return { rx: selected, reason: resolveDesiredTxs(map, selected, groundAt).some((s) => s.id === txId) ? 'linked' : 'nearest' };
  const linked = servedBy(map, txId, groundAt);
  const picked = linked.find((rx) => rx.id === map.zonesForRxId);
  if (picked) return { rx: picked, reason: 'linked' };
  const linkedNearest = nearest(tx, linked, map, groundAt);
  if (linkedNearest) return { rx: linkedNearest, reason: 'linked' };
  const any = nearest(tx, receivers(map), map, groundAt);
  return any ? { rx: any, reason: 'nearest' } : null;
}

function modelGainNote(map: MapScenario, sensor: Sensor): string | undefined {
  const model = sensor.antenna.modelId === OMNI_MODEL_ID ? undefined : findModel(map, sensor.antenna.modelId);
  return model ? `Set by antenna model ${model.name}. Edit the model to change its gain.` : undefined;
}

export function manualLinkDetails(shared: LinkInputs, channel?: CalculatorSettings['channel']) {
  const manualOtherLossDb = shared.otherLossDb;
  const sharedFrequencyGhz = shared.frequencyGhz;
  let rejectionDb = 0;
  let polarizationDb = 0;
  if (channel?.enabled) {
    const operatingMhz = shared.frequencyGhz * 1000;
    const tx = { fMhz: channel.txCentreMhz === 'default' ? operatingMhz : channel.txCentreMhz, bwMhz: channel.txBandwidthMhz };
    const rx = {
      fMhz: channel.rxCentreMhz === 'default' ? operatingMhz : channel.rxCentreMhz, bwMhz: channel.rxBandwidthMhz,
      acrDb: channel.acrDb, mask: channel.rejectionMask,
    };
    // Identical passbands have zero rejection, including when their edges round in floating point.
    if (tx.fMhz !== rx.fMhz || tx.bwMhz !== rx.bwMhz) rejectionDb = frequencyRejectionDb(tx, rx, channel.rejectionModel);
    polarizationDb = polarizationMismatchDb(channel.txPolarization, channel.rxPolarization, channel.xpdDb);
  }
  const derivedOtherLossDb = rejectionDb + polarizationDb;
  const inputs = derivedOtherLossDb === 0 ? shared : { ...shared, otherLossDb: manualOtherLossDb + derivedOtherLossDb };
  return { inputs, elevationKnown: true, sharedFrequencyGhz, manualOtherLossDb, derivedOtherLossDb, pair: null, propagationLossDb: 0, rejectionDb, polarizationDb, pattern: ZERO_PATTERN_LOSS, txGainNote: undefined, rxGainNote: undefined };
}

export function activeLinkDetails(state: LinkState & { calculator?: CalculatorSettings }, groundAt: GroundAt, pin: LinkPin | null = null) {
  const { map, inputs: shared } = state;
  const pair = activePair(map, groundAt, shared, pin);
  if (!pair) return manualLinkDetails(shared, state.calculator?.channel);
  const manualOtherLossDb = shared.otherLossDb;
  const sharedFrequencyGhz = shared.frequencyGhz;
  const { tx, rx } = pair;
  const distanceM = separationM(tx, rx, groundAt, map.useTerrainElevation);
  const { inputs, rejectionDb, polarizationDb, pattern } = pairLinkInputs(map, shared, tx, rx, distanceM, { elevationsM: pairElevationsM(tx, rx, groundAt, map.useTerrainElevation) });
  const propagation = pairPropagation(map, tx, rx, inputs.frequencyGhz, groundAt);
  inputs.otherLossDb += propagation.lossDb;
  const elevationKnown = [tx, rx].every(s => groundOf(s, groundAt, map.useTerrainElevation) !== null) && Number.isFinite(propagation.lossDb);
  const derivedOtherLossDb = rejectionDb + polarizationDb + pattern.totalDb + propagation.lossDb;
  return { inputs, elevationKnown, sharedFrequencyGhz, manualOtherLossDb, derivedOtherLossDb, pair, propagationLossDb: propagation.lossDb, rejectionDb, polarizationDb, pattern, txGainNote: modelGainNote(map, tx), rxGainNote: modelGainNote(map, rx) };
}

export function activeInputs(state: LinkState, groundAt: GroundAt, pin: LinkPin | null = null): LinkInputs {
  return activeLinkDetails(state, groundAt, pin).inputs;
}

/** False when endpoint or path-profile elevation is unavailable for the active link. */
export function activeElevationKnown(state: LinkState, groundAt: GroundAt, pin: LinkPin | null = null): boolean {
  return activeLinkDetails(state, groundAt, pin).elevationKnown;
}

/** Calculator keys that belong to a sensor of the active pair (inverse of pairInputs). */
const SENSOR_FIELDS: Partial<Record<keyof LinkInputs, ['tx' | 'rx', keyof Sensor]>> = {
  transmitPowerDbm: ['tx', 'powerDbm'],
  txGainDbi: ['tx', 'gainDbi'],
  txLossDb: ['tx', 'cableLossDb'],
  txId: ['tx', 'name'],
  rxGainDbi: ['rx', 'gainDbi'],
  rxLossDb: ['rx', 'cableLossDb'],
  rxId: ['rx', 'name'],
  sensitivityDbm: ['rx', 'sensitivityDbm'],
  fadeMarginTargetDb: ['rx', 'fadeMarginTargetDb'],
  interferenceThresholdDbm: ['rx', 'interferenceThresholdDbm'],
};

const replaceSensor = (map: MapScenario, next: Sensor): MapScenario => ({ ...map, sensors: applyAimTracking(map.sensors.map((s) => (s.id === next.id ? next : s))) });

/** The range solver moves its first endpoint. Reverse the endpoints to move Rx. */
export function moveAlongBearing(map: MapScenario, pair: Pair, moving: 'tx' | 'rx', distanceM: number, groundAt: GroundAt) {
  const mover = pair[moving];
  const fixed = pair[moving === 'tx' ? 'rx' : 'tx'];
  const local = (sensor: Sensor) => ({ ...toLocalM(sensor), aglM: sensor.aglM });
  const input = {
    tx: local(mover),
    rx: local(fixed),
    groundAt: (xM: number, yM: number, role: 'tx' | 'rx') => groundOf({ ...toLatLon({ xM, yM }), mount: (role === 'tx' ? mover : fixed).mount }, groundAt, map.useTerrainElevation) ?? 0,
    flat: !map.useTerrainElevation && !buildingsOf(groundAt),
  };
  const solved = solveTxAlongBearing(input, distanceM);
  if (!solved.ok) {
    // Unknown ground reads as zero, so a failure is only final once the scanned stretch has data.
    const searchEnd = !input.flat && Number.isFinite(distanceM) && distanceM > 0 ? toLatLon(radialSearchEnd(input, distanceM)) : undefined;
    return { ...solved, searchEnd };
  }
  return { ok: true as const, sensor: { ...mover, ...toLatLon(solved.tx) } };
}

export function applyInputEdit<S extends LinkState, K extends keyof LinkInputs>(
  state: S, key: K, value: LinkInputs[K], groundAt: GroundAt, pin: LinkPin | null = null,
): { ok: true; state: S } | { ok: false; reason: string } {
  const pair = activePair(state.map, groundAt, state.inputs, pin);
  if (!pair) return { ok: true, state: { ...state, inputs: { ...state.inputs, [key]: value } } };

  if (key === 'distanceM') {
    const moved = moveAlongBearing(state.map, pair, 'tx', value as number, groundAt);
    return moved.ok ? { ok: true, state: { ...state, map: replaceSensor(state.map, moved.sensor) } } : moved;
  }

  if (key === 'frequencyGhz' && pair.tx.frequencyGhz !== 'default') {
    return { ok: true, state: { ...state, map: replaceSensor(state.map, { ...pair.tx, frequencyGhz: value as number }) } };
  }
  const field = SENSOR_FIELDS[key];
  if (!field) return { ok: true, state: { ...state, inputs: { ...state.inputs, [key]: value } } };
  const [role, sensorKey] = field;
  const owner = pair[role];
  const gainNote = sensorKey === 'gainDbi' ? modelGainNote(state.map, owner) : undefined;
  if (gainNote) return { ok: false, reason: gainNote };
  return { ok: true, state: { ...state, map: replaceSensor(state.map, { ...pair[role], [sensorKey]: value }) } };
}
