import { DEFAULT_CALCULATOR } from '../data/defaults';
import type { AppState, LinkInputs, LinkObjective } from '../types';
import type { activeLinkDetails } from './activeLink';
import { effectiveMarginDb, pairVerdict } from './interference';
import { noiseFloorDbm } from './isolation';
import type { LinkResult } from './rf';

export function powerUnits(dbm: number) {
  const mw = 10 ** (dbm / 10);
  return { dbm, mw, w: mw / 1000 };
}

export function calculatorDetails(state: Pick<AppState, 'calculator' | 'map'>, link: ReturnType<typeof activeLinkDetails>, result: LinkResult) {
  const settings = state.calculator ?? DEFAULT_CALCULATOR;
  const { inputs, pair, elevationKnown } = link;
  const rx = pair?.rx;
  const protectionMarginDb = rx ? effectiveMarginDb(state.map, rx) : settings.protectionMarginDb;
  const thresholdDbm = inputs.interferenceThresholdDbm;
  const protectedLimitDbm = thresholdDbm - protectionMarginDb;
  const bandwidthMhz = rx?.bandwidthMhz ?? settings.bandwidthMhz;
  const noiseFigureDb = rx?.noiseFigureDb ?? settings.noiseFigureDb;
  const noise = noiseFloorDbm(bandwidthMhz, noiseFigureDb);
  const eirp = powerUnits(inputs.transmitPowerDbm - inputs.txLossDb + inputs.txGainDbi);
  const losses: [string, number][] = [
    ['Tx cable and connector loss', inputs.txLossDb],
    ['Rx cable and connector loss', inputs.rxLossDb],
    ['Polarization mismatch (manual)', inputs.polarizationLossDb],
    ['Obstruction / environment loss', inputs.obstructionLossDb],
    ['Other loss (manual)', link.manualOtherLossDb],
  ];
  if (pair) losses.push(
    ['Diffraction (propagation)', link.propagationLossDb],
    ['Frequency rejection', link.rejectionDb],
    ['XPD / polarization (derived)', link.polarizationDb],
    ['Tx pattern loss', link.pattern.txDb],
    ['Rx pattern loss', link.pattern.rxDb],
  );
  return {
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
    eirpHeadroomDb: settings.eirpLimitEnabled ? settings.eirpLimitDbm - eirp.dbm : null,
  };
}

export function formatLinkBudget(inputs: LinkInputs, result: LinkResult, details: ReturnType<typeof calculatorDetails>, objective: LinkObjective, version: string): string {
  const value = (number: number, unit: string) => Number.isFinite(number) ? `${number} ${unit}` : 'Unavailable';
  return [
    `Scenario: ${inputs.scenarioName || 'Untitled scenario'}`,
    `Pair: ${details.pairName}`,
    `Objective: ${objective === 'desired' ? 'Desired communication' : 'Interference avoidance'}`,
    `Frequency: ${value(inputs.frequencyGhz, 'GHz')}`,
    `Distance: ${value(inputs.distanceM, 'm')}`,
    `Tx power: ${value(inputs.transmitPowerDbm, 'dBm')}`,
    `Tx gain: ${value(inputs.txGainDbi, 'dBi')}`,
    `Rx gain: ${value(inputs.rxGainDbi, 'dBi')}`,
    ...details.losses.map(([label, loss]) => `${label}: ${value(loss, 'dB')}`),
    `Total system losses: ${value(result.totalLossDb, 'dB')}`,
    `FSPL: ${value(result.fsplDb, 'dB')}`,
    `Rx power: ${value(result.receivedPowerDbm, 'dBm')} (${value(result.receivedPowerMw, 'mW')})`,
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
