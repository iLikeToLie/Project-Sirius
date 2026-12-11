import { DEFAULT_CALCULATOR } from '../data/defaults';
import type { AppState, LinkInputs, LinkObjective, Sensor } from '../types';
import { maxTxPowerForEirp } from './antenna';
import { buildingsOf, withBuildings } from './buildings';
import { activeLinkDetails, applyInputEdit, type LinkState } from './activeLink';
import { effectiveMarginDb, pairVerdict } from './interference';
import { DEFAULT_RECEIVER_NOISE_FIGURE_DB, noiseFloorDbm } from './isolation';
import type { LatLon } from './geo';
import type { GroundAt } from './elevation';
import { buildProfile, bullingtonLossDb, fresnelRadiusM } from './propagation';
import { calculateLink, formatNumber, wavelengthM, type LinkResult } from './rf';
import { thresholdSlantRangeM } from './thresholds';

const FREQUENCY_REJECTION_LABEL = 'Frequency rejection';
const DERIVED_POLARIZATION_LABEL = 'XPD / polarization (derived)';

export function powerUnits(dbm: number) {
  const mw = 10 ** (dbm / 10);
  return { dbm, mw, w: mw / 1000 };
}

export function calculatorDetails(state: Pick<AppState, 'calculator' | 'map'>, link: ReturnType<typeof activeLinkDetails>, result: LinkResult, otherLossLabel = 'Other loss (manual)') {
  const settings = state.calculator ?? DEFAULT_CALCULATOR;
  const { inputs, pair, elevationKnown } = link;
  const rx = pair?.rx;
  const protectionMarginDb = rx ? effectiveMarginDb(state.map, rx) : settings.protectionMarginDb;
  const thresholdDbm = inputs.interferenceThresholdDbm;
  const protectedLimitDbm = thresholdDbm - protectionMarginDb;
  const bandwidthMhz = rx?.bandwidthMhz ?? (settings.channel?.enabled ? settings.channel.rxBandwidthMhz : settings.bandwidthMhz);
  const noiseFigureDb = rx ? rx.noiseFigureDb ?? DEFAULT_RECEIVER_NOISE_FIGURE_DB : settings.noiseFigureDb;
  const noise = noiseFloorDbm(bandwidthMhz, noiseFigureDb);
  const eirp = powerUnits(inputs.transmitPowerDbm - inputs.txLossDb + inputs.txGainDbi);
  const losses: [string, number][] = [
    ['Tx cable and connector loss', inputs.txLossDb],
    ['Rx cable and connector loss', inputs.rxLossDb],
    ['Polarization mismatch (manual)', inputs.polarizationLossDb],
    ['Obstruction / environment loss', inputs.obstructionLossDb],
    [otherLossLabel, link.manualOtherLossDb],
  ];
  if (pair) losses.push(['Diffraction (propagation)', link.propagationLossDb]);
  if (pair || settings.channel?.enabled) losses.push(
    [FREQUENCY_REJECTION_LABEL, link.rejectionDb],
    [DERIVED_POLARIZATION_LABEL, link.polarizationDb],
  );
  if (pair) losses.push(
    ['Tx pattern loss', link.pattern.txDb],
    ['Rx pattern loss', link.pattern.rxDb],
  );
  return {
    pair,
    pairName: `${inputs.txId || 'Tx'} → ${inputs.rxId || 'Rx'}`,
    elevationKnown, losses, protectionMarginDb, thresholdDbm, protectedLimitDbm, bandwidthMhz, noiseFigureDb,
    propagationModel: pair && state.map.propagationModel === 'terrain' ? 'Terrain diffraction' : 'Free space',
    thresholdHeadroomDb: result.interferenceMarginDb,
    protectedHeadroomDb: protectedLimitDbm - result.receivedPowerDbm,
    secondaryVerdict: pairVerdict({ result, elevationKnown }, inputs, protectionMarginDb),
    noiseFloorDbm: noise,
    snrDb: result.receivedPowerDbm - noise,
    txPower: powerUnits(inputs.transmitPowerDbm),
    rxPower: powerUnits(result.receivedPowerDbm),
    eirp,
    eirpLimitDbm: settings.eirpLimitEnabled ? settings.eirpLimitDbm : null,
    eirpHeadroomDb: settings.eirpLimitEnabled ? settings.eirpLimitDbm - eirp.dbm : null,
  };
}

export function formatLinearPower(value: number) {
  if (!Number.isFinite(value)) return 'Unavailable';
  return value < 0.001 ? value.toExponential(3) : String(Number(value.toPrecision(5)));
}

export type ClearanceResult = NonNullable<ReturnType<typeof fresnelClearance>> & { fromTxM?: number };

export function formatLinkBudget(inputs: LinkInputs, result: LinkResult, details: ReturnType<typeof calculatorDetails>, objective: LinkObjective, version: string, clearance?: ClearanceResult | null): string {
  const value = (number: number, unit: string, digits = 2) => Number.isFinite(number) ? `${formatNumber(number, digits)} ${unit}` : 'Unavailable';
  const power = ({ dbm, mw, w }: ReturnType<typeof powerUnits>) => Number.isFinite(dbm)
    ? `${value(dbm, 'dBm')} (${formatLinearPower(mw)} mW, ${formatLinearPower(w)} W)`
    : 'Unavailable';
  const position = (sensor: Sensor) =>
    `${formatNumber(sensor.lat, 6)}, ${formatNumber(sensor.lon, 6)} (${value(sensor.aglM, 'm')} AGL, ${sensor.mount} mount)`;
  const { pair, eirpLimitDbm, eirpHeadroomDb } = details;
  return [
    `Scenario: ${inputs.scenarioName || 'Untitled scenario'}`,
    `Pair: ${details.pairName}`,
    ...(pair ? [`Tx position: ${position(pair.tx)}`, `Rx position: ${position(pair.rx)}`] : []),
    `Objective: ${objective === 'desired' ? 'Desired communication' : 'Interference avoidance'}`,
    `Frequency: ${value(inputs.frequencyGhz, 'GHz')}`,
    `Wavelength: ${value(result.wavelengthM, 'm', 4)}`,
    `Distance: ${value(inputs.distanceM, 'm')}`,
    ...(clearance ? [`Clearance (60% F1): ${clearance.passes ? 'Pass' : 'Fail'} (${formatNumber(clearance.clearancePercent)}% of F1${pair ? '' : ', assumed obstruction'})`] : []),
    `Tx power: ${power(details.txPower)}`,
    `Boresight EIRP: ${power(details.eirp)}`,
    `EIRP limit: ${eirpLimitDbm === null || eirpHeadroomDb === null ? 'Off' : `${value(eirpLimitDbm, 'dBm')}, headroom ${value(eirpHeadroomDb, 'dB')}`}`,
    `Tx gain: ${value(inputs.txGainDbi, 'dBi')}`,
    `Rx gain: ${value(inputs.rxGainDbi, 'dBi')}`,
    ...details.losses.map(([label, loss]) => `${label}: ${value(loss, 'dB')}`),
    `Total system losses: ${value(result.totalLossDb, 'dB')}`,
    `FSPL: ${value(result.fsplDb, 'dB')}`,
    `Rx power: ${power(details.rxPower)}`,
    `Sensitivity: ${value(inputs.sensitivityDbm, 'dBm')}`,
    `Interference threshold: ${value(details.thresholdDbm, 'dBm')}`,
    `Protected limit: ${value(details.protectedLimitDbm, 'dBm')}`,
    `Protection margin: ${value(details.protectionMarginDb, 'dB')}`,
    `Threshold headroom: ${value(details.thresholdHeadroomDb, 'dB')}`,
    `Protected headroom: ${value(details.protectedHeadroomDb, 'dB')}`,
    `Link margin: ${value(result.linkMarginDb, 'dB')}`,
    `Fade margin target: ${value(inputs.fadeMarginTargetDb, 'dB')}`,
    `Status: ${result.status}`,
    `Interference verdict: ${details.secondaryVerdict}`,
    `Propagation model: ${details.propagationModel}`,
    `Elevation known: ${details.elevationKnown ? 'Yes' : 'No'}`,
    `App version: ${version}`,
  ].join('\n');
}

export function calculatorTargetDbm(inputs: LinkInputs, objective: LinkObjective, protectedLimitDbm: number, customMarginDb = inputs.fadeMarginTargetDb) {
  return objective === 'desired' ? inputs.sensitivityDbm + customMarginDb : protectedLimitDbm;
}

type BearingSolve = {
  state: LinkState;
  groundAt: GroundAt;
  objective: LinkObjective;
  pair: { tx: Sensor; rx: Sensor };
};

export function bearingScanLimitM(link: ReturnType<typeof activeLinkDetails>, targetDbm: number) {
  const otherLossDb = link.manualOtherLossDb + link.rejectionDb + link.polarizationDb;
  const freeSpaceM = thresholdSlantRangeM({ ...link.inputs, otherLossDb }, targetDbm);
  return Math.min(50_000, Math.max(1, link.inputs.distanceM, 4 * freeSpaceM));
}

type PathIssue = 'terrain pending' | 'buildings pending' | 'terrain failed' | 'buildings failed';
type CandidateStatus = 'passing' | 'failing' | 'unreachable' | 'terrain unavailable' | PathIssue;

/** Check the whole path even when a missing sample would stop the propagation profile early. */
export function pathDataIssue(tx: LatLon, rx: LatLon, groundAt: GroundAt, useTerrainElevation: boolean): PathIssue | undefined {
  const buildingAt = buildingsOf(groundAt);
  if (buildingAt?.isPathFailed?.(tx, rx)) return 'buildings failed';
  let buildingsPending = buildingAt?.isPathKnown?.(tx, rx) === false;
  let terrainPending = false;
  let terrainFailed = false;
  const pointKnown = buildingAt?.isPathKnown ? undefined : buildingAt?.isKnown;
  if (pointKnown || (useTerrainElevation && (groundAt.isPending || groundAt.isFailed))) {
    buildProfile(tx, rx, withBuildings(p => {
      if (pointKnown?.(p) === false) buildingsPending = true;
      if (useTerrainElevation) {
        terrainFailed ||= groundAt.isFailed?.(p) === true;
        terrainPending ||= groundAt.isPending?.(p) === true;
      }
      return 0;
    }, buildingAt ? () => 0 : undefined));
  }
  if (terrainFailed) return 'terrain failed';
  if (buildingsPending) return 'buildings pending';
  if (terrainPending) return 'terrain pending';
}

export function verifyBearingDistance({ state, groundAt, objective, pair }: BearingSolve, targetDbm: number, distanceM: number): CandidateStatus {
  const pin = { txId: pair.tx.id, rxId: pair.rx.id, scope: 'pair' } as const;
  const edited = applyInputEdit(state, 'distanceM', distanceM, groundAt, pin);
  if (!edited.ok) return 'unreachable';

  const tx = edited.state.map.sensors.find(sensor => sensor.id === pair.tx.id)!;
  const issue = pathDataIssue(tx, pair.rx, groundAt, state.map.useTerrainElevation);
  if (issue) return issue;
  const candidate = activeLinkDetails(edited.state, groundAt, pin);
  // With free-space loss, the budget itself only samples the endpoints.
  const pathKnown = !state.map.useTerrainElevation || state.map.propagationModel === 'terrain'
    || buildProfile(tx, pair.rx, groundAt) !== null;
  if (!candidate.elevationKnown || !pathKnown) return 'terrain unavailable';
  const power = calculateLink(candidate.inputs, objective).receivedPowerDbm;
  return Number.isFinite(power) && (objective === 'desired' ? power >= targetDbm : power <= targetDbm) ? 'passing' : 'failing';
}

const isVerified = (status: CandidateStatus) => status === 'passing' || status === 'failing';

function solveBearingDistance(bearing: BearingSolve, targetDbm: number) {
  const { state, groundAt, objective, pair } = bearing;
  const pin = { txId: pair.tx.id, rxId: pair.rx.id, scope: 'pair' } as const;
  const limitM = bearingScanLimitM(activeLinkDetails(state, groundAt, pin), targetDbm);
  let verifiedToM = NaN;
  let passingM = NaN;
  let boundaryM = NaN;
  let coverageEndM = NaN;
  let hasPassing = false;
  let waitingFor: PathIssue | undefined;
  let terrainUnavailable = false;
  let coverageLimited = false;
  const verify = (distanceM: number) => {
    const status = verifyBearingDistance(bearing, targetDbm, distanceM);
    if (status === 'buildings pending' || status === 'terrain pending' || status === 'buildings failed' || status === 'terrain failed') waitingFor = status;
    if (status === 'terrain unavailable') terrainUnavailable = true;
    return status;
  };

  const minM = 0.001;
  const steps = 200;
  const desired = objective === 'desired';
  let outerRun = true;
  if (Number.isFinite(limitM)) {
    for (let i = steps; i >= 0; i--) {
      let distanceM = i === steps ? limitM : minM * (limitM / minM) ** (i / steps);
      const sampledM = distanceM;
      const sampledStatus = verify(distanceM);
      let status = sampledStatus;
      if (waitingFor) break;
      if (!Number.isFinite(verifiedToM)) {
        if (!isVerified(status)) {
          if (status === 'terrain unavailable') coverageEndM = distanceM;
          continue;
        }
        coverageLimited = Number.isFinite(coverageEndM);
        // Refine the edge of coverage before deciding whether the outermost candidate passes.
        for (let k = 0; k < 24 && coverageEndM - distanceM > 0.001; k++) {
          const middleM = (distanceM + coverageEndM) / 2;
          const middle = verify(middleM);
          if (waitingFor) break;
          if (isVerified(middle)) {
            distanceM = middleM;
            status = middle;
          } else coverageEndM = middleM;
        }
        verifiedToM = distanceM;
        if (waitingFor) break;
        if (distanceM !== sampledM) {
          if (status === 'passing') {
            hasPassing = true;
            passingM = distanceM;
            if (desired) break;
          } else if (!desired) {
            outerRun = false;
          }
          boundaryM = distanceM;
          distanceM = sampledM;
          status = sampledStatus;
        }
      }

      if (status === 'passing') {
        hasPassing = true;
        if (desired || outerRun) passingM = distanceM;
        if (desired) break;
        if (!outerRun) break;
      } else {
        if (desired || outerRun) boundaryM = distanceM;
        if (!desired) {
          outerRun = false;
          if (Number.isFinite(passingM)) break;
        }
      }
    }
  }
  for (let i = 0; !waitingFor && i < 24 && Math.abs(boundaryM - passingM) > 0.001; i++) {
    const middleM = (passingM + boundaryM) / 2;
    if (verify(middleM) === 'passing') passingM = middleM;
    else boundaryM = middleM;
  }
  const verified = !waitingFor && Number.isFinite(passingM) && verify(passingM) === 'passing';
  return { distanceM: verified ? passingM : NaN, verifiedToM, coverageLimited, terrainUnavailable, waitingFor, hasPassing };
}

type SolveLimits = { objective: LinkObjective; protectionMarginDb: number; eirpLimitDbm?: number };

export function solveCalculatorTarget(inputs: LinkInputs, result: LinkResult, targetDbm: number, bearing?: BearingSolve, limits?: SolveLimits) {
  // At zero protection margin, equality with the interference threshold still fails.
  const solveTargetDbm = limits?.objective === 'avoidance' && limits.protectionMarginDb === 0 ? targetDbm - 1e-9 : targetDbm;
  const gainChangeDb = solveTargetDbm - result.receivedPowerDbm;
  const bearingSolution = bearing && solveBearingDistance(bearing, targetDbm);
  const powerAtTargetDbm = inputs.transmitPowerDbm + gainChangeDb;
  const limit = limits?.eirpLimitDbm;
  const maxDbm = limit === undefined ? Infinity : maxTxPowerForEirp(limit, inputs.txLossDb, inputs.txGainDbi);
  const powerCappedByEirp = limits?.objective === 'avoidance' && Number.isFinite(powerAtTargetDbm) && powerAtTargetDbm > maxDbm;
  const transmitPowerDbm = powerCappedByEirp ? maxDbm : powerAtTargetDbm;
  const txGainMaxPowerDbm = limit === undefined ? Infinity : maxTxPowerForEirp(limit, inputs.txLossDb, inputs.txGainDbi + gainChangeDb);
  return {
    distanceM: bearingSolution ? bearingSolution.distanceM : thresholdSlantRangeM(inputs, targetDbm),
    bearingSolution,
    transmitPowerDbm,
    gainChangeDb,
    powerCappedByEirp,
    txPowerEirpOverageDb: transmitPowerDbm - maxDbm,
    txGainEirpOverageDb: inputs.transmitPowerDbm - txGainMaxPowerDbm,
    currentEirpOverageDb: inputs.transmitPowerDbm - maxDbm,
  };
}

export function budgetSteps(inputs: LinkInputs, result: LinkResult, losses: [string, number][]) {
  const changes: [string, number][] = [
    ['Tx gain', inputs.txGainDbi],
    ['Free-space path loss', -result.fsplDb],
    ...losses.slice(1)
      .filter(([label, loss]) => loss !== 0 || label === FREQUENCY_REJECTION_LABEL || label === DERIVED_POLARIZATION_LABEL)
      .map(([label, loss]): [string, number] => [label, -loss]),
    ['Rx gain', inputs.rxGainDbi],
  ];
  if (inputs.txLossDb !== 0) changes.unshift(['Tx cable and connector loss', -inputs.txLossDb]);
  let levelDbm = inputs.transmitPowerDbm;
  return [
    { label: 'Tx power', changeDb: null, levelDbm },
    ...changes.map(([label, changeDb]) => {
      levelDbm += changeDb;
      return { label, changeDb, levelDbm };
    }),
    { label: 'Rx power', changeDb: null, levelDbm },
  ];
}

export function fresnelClearance(distanceM: number, fromTxM: number, heightAboveRayM: number, wavelength: number) {
  if (fromTxM <= 0 || fromTxM >= distanceM) return null;
  const radiusM = fresnelRadiusM(fromTxM, distanceM - fromTxM, wavelength);
  if (!Number.isFinite(radiusM) || radiusM <= 0 || !Number.isFinite(heightAboveRayM)) return null;
  return { radiusM, clearancePercent: -100 * heightAboveRayM / radiusM, passes: heightAboveRayM <= -0.6 * radiusM };
}

export function limitingClearance(tx: Sensor, rx: Sensor, groundAt: GroundAt, frequencyGhz: number) {
  const profile = buildProfile(tx, rx, groundAt, 30, { from: tx.mount === 'street', to: rx.mount === 'street' });
  if (!profile) return null;
  const { distancesM, groundM } = profile;
  const last = distancesM.length - 1;
  const txElev = groundM[0] + tx.aglM;
  const rxElev = groundM[last] + rx.aglM;
  const { worstIndex } = bullingtonLossDb(profile, txElev, rxElev, frequencyGhz);
  if (worstIndex < 0) return null;
  const fromTxM = distancesM[worstIndex];
  const distanceM = distancesM[last];
  const rayM = txElev + (rxElev - txElev) * fromTxM / distanceM;
  const clearance = fresnelClearance(distanceM, fromTxM, groundM[worstIndex] - rayM, wavelengthM(frequencyGhz));
  return clearance && { ...clearance, fromTxM };
}

const SENSITIVITY_LOSSES = [
  ['Tx cable loss', 'txLossDb'],
  ['Rx cable loss', 'rxLossDb'],
  ['Polarization mismatch', 'polarizationLossDb'],
  ['Obstruction / environment', 'obstructionLossDb'],
  ['Other loss (manual)', 'otherLossDb'],
] as const;

export function inputSensitivity(inputs: LinkInputs, objective: LinkObjective, targetDbm: number, manualOtherLossDb: number) {
  const headroom = (input: LinkInputs) => {
    const received = calculateLink(input, objective).receivedPowerDbm;
    return objective === 'desired' ? received - targetDbm : targetDbm - received;
  };
  const baseline = headroom(inputs);
  type Change = [string, typeof SENSITIVITY_LOSSES[number][1] | 'transmitPowerDbm' | 'txGainDbi' | 'rxGainDbi' | 'distanceM' | 'frequencyGhz', number, number, string, string];
  const changes: Change[] = [
    ['Tx power', 'transmitPowerDbm', -1, 1, '−1 dB', '+1 dB'],
    ['Tx gain', 'txGainDbi', -1, 1, '−1 dB', '+1 dB'],
    ['Rx gain', 'rxGainDbi', -1, 1, '−1 dB', '+1 dB'],
    ...SENSITIVITY_LOSSES.map(([label, key]): Change => {
      const decrease = Math.min(1, key === 'otherLossDb' ? manualOtherLossDb : inputs[key]);
      return [label, key, -decrease, 1, decrease === 0 ? '0 dB' : `−${Number(formatNumber(decrease))} dB`, '+1 dB'];
    }),
    ['Distance', 'distanceM', -0.5 * inputs.distanceM, inputs.distanceM, '×0.5', '×2'],
    ['Frequency', 'frequencyGhz', -0.1 * inputs.frequencyGhz, 0.1 * inputs.frequencyGhz, '−10%', '+10%'],
  ];
  return changes.map(([label, key, low, high, lowLabel, highLabel]) => ({
    label, lowLabel, highLabel,
    lowDb: headroom({ ...inputs, [key]: inputs[key] + low }) - baseline,
    highDb: headroom({ ...inputs, [key]: inputs[key] + high }) - baseline,
  })).sort((a, b) => Math.max(Math.abs(b.lowDb), Math.abs(b.highDb)) - Math.max(Math.abs(a.lowDb), Math.abs(a.highDb)));
}
