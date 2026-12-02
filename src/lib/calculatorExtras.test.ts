import { describe, expect, it } from 'vitest';
import { DEFAULT_CALCULATOR, freshDefaultState } from '../data/defaults';
import { activeLinkDetails, applyInputEdit } from './activeLink';
import { withBuildings } from './buildings';
import { newSectorModel } from './antenna';
import { budgetSteps, calculatorDetails, calculatorTargetDbm, formatLinkBudget, fresnelClearance, inputSensitivity, limitingClearance, powerUnits, solveCalculatorTarget, verifyBearingDistance } from './calculatorExtras';
import { toLocalM, type LatLon } from './geo';
import { calculateLink } from './rf';

const flat = () => 0;
const detailsFor = (state = freshDefaultState(), groundAt: Parameters<typeof activeLinkDetails>[1] = flat) => {
  const link = activeLinkDetails(state, groundAt);
  const result = calculateLink(link.inputs, state.linkObjective);
  return { link, result, details: calculatorDetails(state, link, result) };
};

describe('Calculator readouts', () => {
  it('copies the EIRP limit and headroom plus both antenna positions for a linked budget', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    Object.assign(tx, { lat: 1.2345678, lon: 103.8765432, aglM: 12.5, mount: 'roof' });
    Object.assign(rx, { lat: 1.3456789, lon: 103.7654321, aglM: 3, mount: 'street' });
    const copy = () => {
      const { link, result, details } = detailsFor(state);
      return formatLinkBudget(link.inputs, result, details, state.linkObjective, 'test');
    };
    expect(copy()).toContain('EIRP limit: Off');
    expect(copy()).toContain('Tx position: 1.234568, 103.876543 (12.50 m AGL, roof mount)');
    expect(copy()).toContain('Rx position: 1.345679, 103.765432 (3.00 m AGL, street mount)');
    const { details } = detailsFor(state);
    state.calculator = { ...DEFAULT_CALCULATOR, eirpLimitEnabled: true, eirpLimitDbm: details.eirp.dbm + 5 };
    expect(copy()).toContain(`EIRP limit: ${(details.eirp.dbm + 5).toFixed(2)} dBm, headroom 5.00 dB`);
  });

  it('preserves the Version 3 default budget with channel settings disabled or neutral', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const workbook = calculateLink(state.inputs, state.linkObjective);
    expect(workbook.receivedPowerDbm).toBeCloseTo(-51.187959957979174, 10);
    expect(detailsFor(state).result).toEqual(workbook);
    const channel = state.calculator!.channel!;
    state.calculator!.channel = { ...channel, rxCentreMhz: 900, rxPolarization: 'H' };
    expect(detailsFor(state).result).toEqual(workbook);
    state.calculator!.channel = { ...channel, enabled: true };
    const neutral = detailsFor(state);
    expect(neutral.result).toEqual(workbook);
    expect(budgetSteps(neutral.link.inputs, neutral.result, neutral.details.losses).map(step => step.label))
      .toEqual(expect.arrayContaining(['Frequency rejection', 'XPD / polarization (derived)']));
    state.inputs.frequencyGhz = 2.4137;
    expect(detailsFor(state).result).toEqual(calculateLink(state.inputs, state.linkObjective));
  });

  it.each([['simple', 22], ['mask', 45]] as const)('applies manual %s rejection and XPD through the budget', (rejectionModel, rejectionDb) => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const baseline = detailsFor(state).result;
    state.calculator!.channel = {
      ...state.calculator!.channel!, enabled: true, txCentreMhz: 2400, rxCentreMhz: 2445,
      acrDb: 22, rejectionModel, rxPolarization: 'H',
    };
    const { link, details, result } = detailsFor(state);
    expect(result.fsplDb).toBe(baseline.fsplDb);
    expect(result.totalLossDb).toBe(baseline.totalLossDb + rejectionDb + 15);
    expect(details.losses).toContainEqual(['Frequency rejection', rejectionDb]);
    expect(details.losses).toContainEqual(['XPD / polarization (derived)', 15]);
    const steps = budgetSteps(link.inputs, result, details.losses);
    expect(steps.map(step => step.label)).toContain('Frequency rejection');
    expect(steps.map(step => step.label)).toContain('XPD / polarization (derived)');
    const copy = formatLinkBudget(link.inputs, result, details, state.linkObjective, 'test');
    expect(copy).toContain(`Frequency rejection: ${rejectionDb}.00 dB`);
    expect(copy).toContain('XPD / polarization (derived): 15.00 dB');
  });

  it('applies overlap rejection from unequal bandwidths at the operating centre', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    state.calculator!.channel = { ...DEFAULT_CALCULATOR.channel, enabled: true, rxBandwidthMhz: 10 };
    const { link } = detailsFor(state);
    expect(link.rejectionDb).toBeCloseTo(3.0103, 4);
    expect(link.polarizationDb).toBe(0);
  });

  it('ignores manual channel settings when a map pair is active', () => {
    const state = freshDefaultState();
    const rx = state.map.sensors.find(sensor => sensor.role === 'rx')!;
    rx.frequencyGhz = 4;
    rx.polarization = 'H';
    const baseline = detailsFor(state);
    state.calculator!.channel = { ...state.calculator!.channel!, enabled: true, rxCentreMhz: 900, rxPolarization: 'H', xpdDb: 40 };
    const linked = detailsFor(state);
    expect(linked).toEqual(baseline);
    expect(linked.link.rejectionDb).toBe(rx.acrDb);
    expect(linked.link.polarizationDb).toBe(15);
  });

  it('accounts for every loss in the active map pair', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    const model = newSectorModel([], 'Test sector');
    state.map.antennaModels = [model];
    tx.antenna.modelId = rx.antenna.modelId = model.id;
    tx.frequencyGhz = 2.5;
    rx.frequencyGhz = 2.4;
    rx.polarization = 'H';
    const { details, result } = detailsFor(state, p => state.map.sensors.some(s => s.lat === p.lat && s.lon === p.lon) ? 0 : 200);
    expect(details.losses).toHaveLength(10);
    expect(details.losses.slice(5).every(([, loss]) => loss > 0)).toBe(true);
    expect(details.losses.reduce((sum, [, loss]) => sum + loss, 0)).toBeCloseTo(result.totalLossDb, 10);
    expect(details.pairName).toBe(`${tx.name} → ${rx.name}`);
  });

  it('uses workspace protection boundaries without changing the workbook status', () => {
    const state = freshDefaultState();
    const rx = state.map.sensors.find(s => s.role === 'rx')!;
    state.linkObjective = 'avoidance';
    const power = detailsFor(state).result.receivedPowerDbm;
    rx.protectionMarginDb = 5;
    rx.interferenceThresholdDbm = power + 5;
    expect(detailsFor(state).details.secondaryVerdict).toBe('Below interference threshold');
    rx.interferenceThresholdDbm = power + 1;
    const { result, details } = detailsFor(state);
    expect(details.secondaryVerdict).toBe('Marginal interference');
    expect(result.status).toBe('Below interference threshold');
    expect(details.protectedHeadroomDb).toBeCloseTo(-4);
    rx.interferenceThresholdDbm = power;
    expect(detailsFor(state).details.secondaryVerdict).toBe('Possible interference');
    expect(detailsFor(state, () => null).details.secondaryVerdict).toBe('Invalid input');
  });

  it('uses linked bandwidth and optional sensor NF, with the workspace default as fallback', () => {
    const state = freshDefaultState();
    const rx = state.map.sensors.find(s => s.role === 'rx')!;
    rx.bandwidthMhz = 10;
    state.calculator = { ...DEFAULT_CALCULATOR, bandwidthMhz: 1, noiseFigureDb: 4 };
    expect(detailsFor(state).details.noiseFloorDbm).toBe(-98);
    rx.noiseFigureDb = 8;
    expect(detailsFor(state).details.noiseFloorDbm).toBe(-96);
    state.map.sensors = [];
    const { details, result } = detailsFor(state);
    expect(details.noiseFloorDbm).toBe(-110);
    expect(details.snrDb).toBeCloseTo(result.receivedPowerDbm + 110);
    expect(details.protectionMarginDb).toBe(3);
  });

  it('converts power and computes boresight EIRP and signed limit headroom', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    Object.assign(state.inputs, { transmitPowerDbm: 30, txLossDb: 2, txGainDbi: 10 });
    expect(powerUnits(30)).toEqual({ dbm: 30, mw: 1000, w: 1 });
    expect(detailsFor(state).details.eirp.dbm).toBe(38);
    expect(detailsFor(state).details.eirpHeadroomDb).toBeNull();
    state.calculator = { ...DEFAULT_CALCULATOR, eirpLimitEnabled: true, eirpLimitDbm: 35 };
    expect(detailsFor(state).details.eirpHeadroomDb).toBe(-3);
  });

  it('formats the named pair and complete budget as plain text', () => {
    const state = freshDefaultState();
    const { link, result, details } = detailsFor(state);
    const budget = formatLinkBudget(link.inputs, result, details, state.linkObjective, 'test-version');
    for (const label of ['Scenario', 'Pair', 'Objective', 'Frequency', 'Distance', 'Tx power', 'Tx gain', 'Rx gain', 'FSPL', 'Rx power', 'Sensitivity', 'Interference threshold', 'Protected limit', 'Protection margin', 'Protected headroom', 'Threshold headroom', 'Link margin', 'Fade margin target', 'Status', 'Interference verdict', 'Propagation model', 'Elevation known', 'App version']) {
      expect(budget).toContain(`${label}: `);
    }
    for (const [label] of details.losses) expect(budget).toContain(`${label}: `);
    expect(budget).toContain(details.pairName);
    expect(budget).toContain(`FSPL: ${result.fsplDb.toFixed(2)} dB`);
    expect(budget).toContain(`Wavelength: ${result.wavelengthM.toFixed(4)} m`);
    expect(budget).toContain(`Rx power: ${result.receivedPowerDbm.toFixed(2)} dBm (${result.receivedPowerMw.toExponential(3)} mW,`);
    expect(budget).toContain('App version: test-version');
  });
});

describe('Calculator analysis', () => {
  it('solves each input independently at the required level, a custom margin and the protected limit', () => {
    const { link: { inputs }, result, details } = detailsFor();
    const required = calculatorTargetDbm(inputs, 'desired', details.protectedLimitDbm);
    const custom = calculatorTargetDbm(inputs, 'desired', details.protectedLimitDbm, 8);
    const protectedLimit = calculatorTargetDbm(inputs, 'avoidance', details.protectedLimitDbm, 8);
    expect(required).toBe(inputs.sensitivityDbm + inputs.fadeMarginTargetDb);
    expect(custom).toBe(inputs.sensitivityDbm + 8);
    expect(protectedLimit).toBe(inputs.interferenceThresholdDbm - details.protectionMarginDb);
    for (const target of [required, custom, protectedLimit]) {
      const { distanceM, transmitPowerDbm, gainChangeDb } = solveCalculatorTarget(inputs, result, target);
      expect(calculateLink({ ...inputs, distanceM }).receivedPowerDbm).toBeCloseTo(target, 10);
      expect(calculateLink({ ...inputs, transmitPowerDbm }).receivedPowerDbm).toBeCloseTo(target, 10);
      expect(calculateLink({ ...inputs, rxGainDbi: inputs.rxGainDbi + gainChangeDb }).receivedPowerDbm).toBeCloseTo(target, 10);
    }
  });

  it('accumulates manual and map-derived losses through the final waterfall step', () => {
    const state = freshDefaultState();
    state.inputs.otherLossDb = 3;
    const [tx, rx] = state.map.sensors;
    const model = newSectorModel([], 'Waterfall sector');
    state.map.antennaModels = [model];
    tx.antenna = { ...tx.antenna, modelId: model.id, azimuthDeg: 190, aimAtId: null };
    rx.cableLossDb = 0;
    const { link, result, details } = detailsFor(state);
    const steps = budgetSteps(link.inputs, result, details.losses);
    expect(link.pattern.totalDb).toBeGreaterThan(0);
    expect(steps.some(step => step.label === 'Tx pattern loss')).toBe(true);
    expect(steps.some(step => step.label === 'Rx cable and connector loss')).toBe(false);
    expect(steps.at(-1)?.label).toBe('Rx power');
    expect(steps.at(-1)?.levelDbm).toBeCloseTo(result.receivedPowerDbm, 10);
  });

  it('calculates signed clearance and checks the 60% boundary', () => {
    expect(fresnelClearance(100, 50, -3, 1)).toEqual({ radiusM: 5, clearancePercent: 60, passes: true });
    expect(fresnelClearance(100, 50, 1, 1)?.clearancePercent).toBe(-20);
    expect(fresnelClearance(100, 50, 0, 1)?.passes).toBe(false);
    expect(fresnelClearance(100, 100, 0, 1)).toBeNull();
  });

  it('reports the limiting obstruction and handles unknown elevation', () => {
    const [tx, rx] = freshDefaultState().map.sensors;
    expect(limitingClearance(tx, rx, flat, 2.4)?.fromTxM).toBeGreaterThan(0);
    expect(limitingClearance(tx, rx, () => null, 2.4)).toBeNull();
  });

  it('sorts sensitivity by impact, flips the sign by objective and preserves derived losses', () => {
    const { link: { inputs } } = detailsFor();
    const base = { ...inputs, txLossDb: 0.5, otherLossDb: 6 };
    const desired = inputSensitivity(base, 'desired', -80, 0);
    const avoidance = inputSensitivity(base, 'avoidance', -80, 0);
    expect(desired[0].label).toBe('Distance');
    expect(desired[0].highDb).toBeCloseTo(-6.0206);
    expect(avoidance[0].highDb).toBeCloseTo(6.0206);
    expect(desired.find(row => row.label === 'Tx cable loss')?.lowDb).toBeCloseTo(0.5);
    expect(desired.find(row => row.label === 'Frequency')?.lowDb).toBeCloseTo(-20 * Math.log10(0.9));
    expect(desired.find(row => row.label === 'Tx power')?.highDb).toBeCloseTo(1);
    expect(avoidance.find(row => row.label === 'Tx power')?.highDb).toBeCloseTo(-1);
    expect(desired.find(row => row.label === 'Other loss (manual)')?.lowDb).toBe(0);
  });
});

it('copies small Tx, EIRP and Rx powers in scientific notation', () => {
  const state = freshDefaultState();
  state.map.sensors = [];
  state.inputs.transmitPowerDbm = -60;
  const { link, result, details } = detailsFor(state);
  const copy = formatLinkBudget(link.inputs, result, details, state.linkObjective, 'test');
  for (const [label, power] of [['Tx power', details.txPower], ['Boresight EIRP', details.eirp], ['Rx power', details.rxPower]] as const) {
    expect(copy).toContain(`${label}: ${power.dbm.toFixed(2)} dBm (${power.mw.toExponential(3)} mW`);
  }
});

it('verifies an avoidance separation after moving Tx across an obstruction', () => {
  const state = freshDefaultState();
  state.linkObjective = 'avoidance';
  state.map.useTerrainElevation = true;
  state.map.propagationModel = 'terrain';
  const [tx, rx] = state.map.sensors;
  const origin = toLocalM(rx);
  const groundAt: Parameters<typeof activeLinkDetails>[1] = point => {
    const at = toLocalM(point);
    const distance = Math.hypot(at.xM - origin.xM, at.yM - origin.yM);
    return distance > 180 && distance < 240 ? 100 : 0;
  };
  const { link, result } = detailsFor(state, groundAt);
  expect(link.propagationLossDb).toBeGreaterThan(30);
  const solution = solveCalculatorTarget(link.inputs, result, -68, { state, groundAt, objective: 'avoidance', pair: { tx, rx } });
  expect(solution.distanceM).toBeGreaterThan(180);
  const edited = applyInputEdit(state, 'distanceM', solution.distanceM, groundAt);
  if (!edited.ok) throw new Error(edited.reason);
  expect(detailsFor(edited.state, groundAt).result.receivedPowerDbm).toBeLessThanOrEqual(-68);
});

it('refines the farthest passing desired distance and rejects unknown candidates', () => {
  const state = freshDefaultState();
  state.map.useTerrainElevation = true;
  state.map.propagationModel = 'free-space';
  const { link, result } = detailsFor(state);
  const pair = link.pair!;
  const target = -68;
  const solve = (groundAt: Parameters<typeof activeLinkDetails>[1]) =>
    solveCalculatorTarget(link.inputs, result, target, { state, groundAt, objective: 'desired', pair }).distanceM;
  const distanceM = solve(flat);
  const powerAt = (distance: number) => {
    const edited = applyInputEdit(state, 'distanceM', distance, flat);
    if (!edited.ok) throw new Error(edited.reason);
    return detailsFor(edited.state).result.receivedPowerDbm;
  };
  expect(powerAt(distanceM)).toBeGreaterThanOrEqual(target);
  expect(powerAt(distanceM + 0.002)).toBeLessThan(target);
  expect(solve(() => null)).toBeNaN();
});

it('withholds a desired range until building data for its path is known', () => {
  const state = freshDefaultState();
  state.map.propagationModel = 'terrain';
  state.map.buildings = true;
  state.map.useTerrainElevation = false;
  const { link, result } = detailsFor(state);
  const pair = link.pair!;
  const origin = toLocalM(pair.rx);
  const inDelayedTile = (p: LatLon) => {
    const point = toLocalM(p);
    const range = Math.hypot(point.xM - origin.xM, point.yM - origin.yM);
    return range > 250 && range < 400;
  };
  let ready = false;
  const buildingAt = Object.assign((p: LatLon) => ready && inDelayedTile(p) ? 100 : 0, {
    isKnown: (p: LatLon) => ready || !inDelayedTile(p),
  });
  const groundAt = withBuildings(flat, buildingAt);
  const bearing = { state, groundAt, objective: 'desired', pair } as const;
  const solve = () => solveCalculatorTarget(link.inputs, result, -70, bearing);
  expect(solve().distanceM).toBeNaN();
  expect(solve().bearingSolution?.waitingFor).toBe('buildings pending');
  expect(verifyBearingDistance(bearing, -70, 4360.86)).toBe('buildings pending');
  ready = true;
  const { distanceM } = solve();
  expect(distanceM).toBeGreaterThan(0);
  expect(distanceM).toBeLessThan(400);
  expect(verifyBearingDistance(bearing, -70, 4360.86)).toBe('failing');
  expect(verifyBearingDistance(bearing, -70, distanceM)).toBe('passing');
});

it('finds the passing avoidance run within elevation coverage', () => {
  const state = freshDefaultState();
  state.map.useTerrainElevation = true;
  state.map.propagationModel = 'terrain';
  const { link, result } = detailsFor(state);
  const pair = link.pair!;
  const origin = toLocalM(pair.rx);
  const groundAt: Parameters<typeof activeLinkDetails>[1] = p => {
    const point = toLocalM(p);
    return Math.hypot(point.xM - origin.xM, point.yM - origin.yM) <= 21_300 ? 0 : null;
  };
  const bearing = { state, groundAt, objective: 'avoidance', pair } as const;
  const waiting = solveCalculatorTarget(link.inputs, result, -79, {
    ...bearing, groundAt: Object.assign((p: LatLon) => groundAt(p), { isPending: (p: LatLon) => groundAt(p) === null }),
  });
  expect(waiting.distanceM).toBeNaN();
  expect(waiting.bearingSolution?.waitingFor).toBe('terrain pending');
  const solution = solveCalculatorTarget(link.inputs, result, -79, bearing);
  expect(solution.bearingSolution?.verifiedToM).toBeCloseTo(21_300, 0);
  expect(solution.bearingSolution?.coverageLimited).toBe(true);
  expect(solution.distanceM).toBeGreaterThan(0);
  expect(solution.distanceM).toBeLessThan(15_000);
  const edited = applyInputEdit(state, 'distanceM', solution.distanceM, groundAt);
  if (!edited.ok) throw new Error(edited.reason);
  expect(calculateLink(activeLinkDetails(edited.state, groundAt).inputs, 'avoidance').receivedPowerDbm).toBeLessThanOrEqual(-79);
});

it.each(['buildings', 'terrain'] as const)('reports terminal %s failures while solving distance', layer => {
  const state = freshDefaultState();
  Object.assign(state.map, { propagationModel: 'terrain', buildings: true, useTerrainElevation: true });
  const { link, result } = detailsFor(state);
  let failed = true;
  const groundAt = layer === 'buildings'
    ? withBuildings(flat, Object.assign(() => 0, { isPathFailed: () => failed, isPathKnown: () => !failed }))
    : Object.assign(() => 0, { isFailed: () => failed });
  const bearing = { state, groundAt, pair: link.pair!, objective: 'desired' } as const;
  const solve = () => solveCalculatorTarget(link.inputs, result, -70, bearing);
  expect(solve().bearingSolution?.waitingFor).toBe(`${layer} failed`);
  expect(solve().distanceM).toBeNaN();
  failed = false;
  expect(solve().distanceM).toBeGreaterThan(0);
});
