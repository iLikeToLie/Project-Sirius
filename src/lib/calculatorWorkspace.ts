import { DEFAULT_CALCULATOR } from '../data/defaults';
import type { AppState, LinkInputs, LinkObjective, Sensor, StandaloneCalculator } from '../types';
import { moveAlongBearing, type activeLinkDetails, type Pair } from './activeLink';
import { findModel, OMNI_MODEL_ID, updateMapSensors } from './antenna';
import { pathDataIssue } from './calculatorExtras';
import type { GroundAt } from './elevation';
import { effectiveMarginDb } from './interference';
import { DEFAULT_RECEIVER_NOISE_FIGURE_DB } from './isolation';
import { toLatLon, toLocalM } from './geo';
import { groundOf, separationM } from './sensors';

export function standaloneCalculator(state: AppState): StandaloneCalculator {
  const settings = state.calculator ?? DEFAULT_CALCULATOR;
  return settings.standalone ?? { ...settings, inputs: state.inputs, objective: state.linkObjective };
}

export function updateStandalone(state: AppState, update: (settings: StandaloneCalculator) => StandaloneCalculator): AppState {
  return { ...state, calculator: { ...(state.calculator ?? DEFAULT_CALCULATOR), standalone: update(standaloneCalculator(state)) } };
}

export function editStandaloneInput<K extends keyof LinkInputs>(state: AppState, key: K, value: LinkInputs[K]): AppState {
  return updateStandalone(state, settings => ({ ...settings, inputs: { ...settings.inputs, [key]: value } }));
}

export const pairName = ({ tx, rx }: Pair) => `${tx.name || 'Tx'} → ${rx.name || 'Rx'}`;

/** A snapshot freezes path losses, so it needs complete terrain and building data, not merely none loading. */
export function canPull(map: AppState['map'], link: ReturnType<typeof activeLinkDetails>, groundAt: GroundAt) {
  const { pair, elevationKnown, inputs } = link;
  return Boolean(pair && elevationKnown && Number.isFinite(inputs.otherLossDb)
    && !pathDataIssue(pair.tx, pair.rx, groundAt, map.useTerrainElevation));
}

export function pullSnapshot(state: AppState, link: ReturnType<typeof activeLinkDetails>, objective: LinkObjective, pulledAt: string, groundAt: GroundAt): AppState {
  const { pair, inputs, derivedOtherLossDb } = link;
  if (!pair || !canPull(state.map, link, groundAt)) return state;
  return updateStandalone(state, settings => ({
    ...settings,
    // Resolved inputs already include pattern attenuation and the other path losses exactly once.
    inputs: { ...inputs },
    objective,
    channel: { ...(settings.channel ?? DEFAULT_CALCULATOR.channel), enabled: false },
    protectionMarginDb: effectiveMarginDb(state.map, pair.rx),
    bandwidthMhz: pair.rx.bandwidthMhz,
    noiseFigureDb: pair.rx.noiseFigureDb ?? DEFAULT_RECEIVER_NOISE_FIGURE_DB,
    source: { pairName: pairName(pair), pulledAt, derivedLossDb: derivedOtherLossDb, txId: pair.tx.id, rxId: pair.rx.id, frequencyGhz: inputs.frequencyGhz },
  }));
}

type Reading = number | string;
type Change = { label: string; before: Reading; after: Reading; unit: string };
type NumericSensorField = 'powerDbm' | 'gainDbi' | 'cableLossDb' | 'sensitivityDbm' | 'interferenceThresholdDbm' | 'fadeMarginTargetDb';

export function buildPushChanges(state: AppState, pair: Pair, moveRx: boolean, groundAt: GroundAt) {
  const { inputs, source } = standaloneCalculator(state);
  // A snapshot pushed back to its own pair with its pulled frequency keeps each endpoint's own frequency.
  const keepFrequencies = source?.txId === pair.tx.id && source.rxId === pair.rx.id && source.frequencyGhz === inputs.frequencyGhz;
  const { map } = state;
  const changes: Change[] = [];
  const notes: string[] = [];
  const values = [inputs.transmitPowerDbm, inputs.txGainDbi, inputs.rxGainDbi, inputs.txLossDb, inputs.rxLossDb,
    inputs.sensitivityDbm, inputs.interferenceThresholdDbm, inputs.fadeMarginTargetDb, inputs.frequencyGhz];
  let error = values.every(Number.isFinite) && inputs.frequencyGhz > 0
    && [inputs.txLossDb, inputs.rxLossDb, inputs.fadeMarginTargetDb].every(value => value >= 0)
    ? undefined : 'Check the standalone frequency, gains, power, cable losses, sensitivity, threshold and fade target.';
  let candidate: Sensor | undefined;
  let searchPath: Pair | undefined;
  const tx = { ...pair.tx };
  const rx = { ...pair.rx };
  const record = (label: string, before: Reading, after: Reading, unit: string) => {
    if (before !== after) changes.push({ label, before, after, unit });
  };
  const set = (sensor: Sensor, key: NumericSensorField, value: number, label: string, unit: string) => {
    record(label, sensor[key], value, unit);
    sensor[key] = value;
  };

  set(tx, 'powerDbm', inputs.transmitPowerDbm, 'Tx power', 'dBm');
  for (const [role, sensor, gain, loss] of [
    ['Tx', tx, inputs.txGainDbi, inputs.txLossDb],
    ['Rx', rx, inputs.rxGainDbi, inputs.rxLossDb],
  ] as const) {
    const model = findModel(map, sensor.antenna.modelId);
    if (!model) {
      set(sensor, 'gainDbi', gain, `${role} gain`, 'dBi');
    } else if (model.kind !== 'omni') {
      notes.push(`${role} gain is set by ${model.name} and will be skipped.`);
    } else if (model.gainDbi !== gain) {
      // Library models own their gain. Use the built-in Omni to change just this endpoint.
      record(`${role} antenna`, model.name, 'Built-in Omni', '');
      record(`${role} gain`, model.gainDbi, gain, 'dBi');
      sensor.antenna = { ...sensor.antenna, modelId: OMNI_MODEL_ID };
      sensor.gainDbi = gain;
    }
    set(sensor, 'cableLossDb', loss, `${role} cable loss`, 'dB');
    // A sensor on the shared frequency already uses this value, so leave it shared.
    if (!keepFrequencies && (sensor.frequencyGhz !== 'default' || state.inputs.frequencyGhz !== inputs.frequencyGhz)) {
      const before = sensor.frequencyGhz === 'default' ? `Shared (${state.inputs.frequencyGhz} GHz)` : sensor.frequencyGhz;
      record(`${role} frequency override`, before, inputs.frequencyGhz, 'GHz');
      sensor.frequencyGhz = inputs.frequencyGhz;
    }
  }
  set(rx, 'sensitivityDbm', inputs.sensitivityDbm, 'Rx sensitivity', 'dBm');
  set(rx, 'interferenceThresholdDbm', inputs.interferenceThresholdDbm, 'Rx interference threshold', 'dBm');
  set(rx, 'fadeMarginTargetDb', inputs.fadeMarginTargetDb, 'Rx fade margin target', 'dB');

  if (moveRx && !error) {
    const before = separationM(tx, rx, groundAt, map.useTerrainElevation);
    if (Math.abs(before - inputs.distanceM) > 0.00001) {
      const moved = moveAlongBearing(map, pair, 'rx', inputs.distanceM, groundAt);
      if (!moved.ok) {
        // The solver reads unknown ground as zero, so only trust a failure once the bearing's terrain is known.
        searchPath = { tx, rx: { ...rx, ...searchEnd(tx, rx, inputs.distanceM) } };
        const issue = pathDataIssue(searchPath.tx, searchPath.rx, groundAt, map.useTerrainElevation);
        error = issue === 'terrain pending' || issue === 'buildings pending' ? 'Waiting for path data along this bearing.'
          : issue ? 'Path data is unavailable along this bearing, so the separation cannot be checked.' : moved.reason;
      } else {
        candidate = moved.sensor;
        if ([tx, candidate].some(sensor => groundOf(sensor, groundAt, map.useTerrainElevation) === null)
          || pathDataIssue(tx, candidate, groundAt, map.useTerrainElevation)
          || Math.abs(separationM(tx, candidate, groundAt, map.useTerrainElevation) - inputs.distanceM) > 0.0001) {
          error = 'Could not verify the requested separation with the available path data.';
        } else {
          record('3D separation (move Rx)', before, inputs.distanceM, 'm');
          rx.lat = candidate.lat;
          rx.lon = candidate.lon;
        }
      }
    }
  }

  return { changes, notes, error, tx, rx, candidate, searchPath };
}

/** Rx can sit no farther than the requested 3D separation from Tx horizontally, so the search ends there. */
function searchEnd(tx: Sensor, rx: Sensor, distanceM: number) {
  const a = toLocalM(tx), b = toLocalM(rx);
  const length = Math.hypot(b.xM - a.xM, b.yM - a.yM) || 1;
  const reach = distanceM + 1;
  return toLatLon({ xM: a.xM + (b.xM - a.xM) / length * reach, yM: a.yM + (b.yM - a.yM) / length * reach });
}

export function applyPushChanges(state: AppState, { changes, error, tx, rx }: ReturnType<typeof buildPushChanges>): AppState {
  if (error || !changes.length) return state;
  return { ...state, map: updateMapSensors(state.map, sensor => sensor.id === tx.id ? tx : sensor.id === rx.id ? rx : sensor) };
}
