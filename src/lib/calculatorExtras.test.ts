import { describe, expect, it } from 'vitest';
import { DEFAULT_CALCULATOR, freshDefaultState } from '../data/defaults';
import { activeLinkDetails } from './activeLink';
import { newSectorModel } from './antenna';
import { calculatorDetails, formatLinkBudget, powerUnits } from './calculatorExtras';
import { calculateLink } from './rf';

const flat = () => 0;
const detailsFor = (state = freshDefaultState(), groundAt: Parameters<typeof activeLinkDetails>[1] = flat) => {
  const link = activeLinkDetails(state, groundAt);
  const result = calculateLink(link.inputs, state.linkObjective);
  return { link, result, details: calculatorDetails(state, link, result) };
};

describe('Calculator readouts', () => {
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

  it('uses linked bandwidth and optional sensor NF, with Calculator settings as fallback', () => {
    const state = freshDefaultState();
    const rx = state.map.sensors.find(s => s.role === 'rx')!;
    rx.bandwidthMhz = 10;
    state.calculator = { ...DEFAULT_CALCULATOR, bandwidthMhz: 1, noiseFigureDb: 4 };
    expect(detailsFor(state).details.noiseFloorDbm).toBe(-100);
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
    expect(budget).toMatch(/Rx power: .* dBm \(.* mW\)/);
    expect(budget).toContain('App version: test-version');
  });
});
