import { describe, expect, it } from 'vitest';
import { freshDefaultState } from '../data/defaults';
import type { MapScenario, ScreeningStatus } from '../types';
import { effectiveGainDbi, maxTxPowerForEirp, newSectorModel, ZERO_PATTERN_LOSS } from './antenna';
import { offsetLatLon, SG_REFERENCE } from './geo';
import { calculateLink } from './rf';
import { evaluatePairs, receiverSummary, type PairResult } from './sensors';
import { assessAll, assessReceiver, effectiveMarginDb, mitigations, pairVerdict, sumDbm, transmitterPowerRange, usesAggregate, worstAssessedLink } from './interference';

const state = freshDefaultState();
const rx = { ...state.map.sensors[1], objective: 'avoidance' as const };
const pair = (txId: string, power: number, intended = false, status: ScreeningStatus = 'Acceptable link'): PairResult => ({
  txId, txName: txId, rxId: rx.id, intended, elevationKnown: true, distanceM: 100,
  propagationLossDb: 0, rejectionDb: 0, polarizationDb: 0, pattern: ZERO_PATTERN_LOSS, clearance: 'unknown',
  result: { ...calculateLink(state.inputs, intended ? 'desired' : 'avoidance'), receivedPowerDbm: power, status },
});

describe('transmitter power range', () => {
  const tx = { ...state.map.sensors[0], id: 'target', powerDbm: 30 };
  const map = { ...state.map, sensors: [tx, rx], aggregateInterference: 'never' as const };

  it('limits a single victim at the protected boundary', () => {
    const p = pair(tx.id, -60);
    const range = transmitterPowerRange(map, tx.id, [p]);
    expect(range).toMatchObject({ maxDbm: 22, limitedBy: rx.id, limitKind: 'threshold', minDbm: null, minFor: null, unknownPaths: 0 });
    const at = (powerDbm: number) => ({ ...p, result: { ...p.result, receivedPowerDbm: p.result.receivedPowerDbm + powerDbm - tx.powerDbm } });
    expect(pairVerdict(at(range.maxDbm), rx, 3)).toBe('Below interference threshold');
    expect(pairVerdict(at(range.maxDbm + 0.01), rx, 3)).toBe('Marginal interference');
  });

  it('caps power using boresight model gain and cable loss only when the EIRP limit binds', () => {
    const model = { ...newSectorModel([], 'Sector'), gainDbi: 18 };
    const radio = { ...tx, gainDbi: 2, cableLossDb: 3, antenna: { ...tx.antenna, modelId: model.id } };
    const scenario = { ...map, sensors: [radio, rx], antennaModels: [model] };
    const pairs = [pair(tx.id, -60)];
    expect(transmitterPowerRange(scenario, tx.id, pairs, 35)).toMatchObject({
      maxDbm: 20, receiverMaxDbm: 22, limitKind: 'eirp', limitedBy: null,
    });
    expect(transmitterPowerRange(scenario, tx.id, pairs, 40)).toEqual(transmitterPowerRange(scenario, tx.id, pairs));
    expect(transmitterPowerRange(scenario, tx.id, pairs, 40)).toMatchObject({
      maxDbm: 22, receiverMaxDbm: 22, limitKind: 'threshold', limitedBy: rx.id,
    });
  });

  it('retains the served-link minimum when the EIRP ceiling makes it infeasible', () => {
    const scenario = { ...map, sensors: [{ ...tx, gainDbi: 10, cableLossDb: 0 }, rx] };
    expect(transmitterPowerRange(scenario, tx.id, [pair(tx.id, -70, true)], 30)).toMatchObject({
      minDbm: 30, maxDbm: 20, receiverMaxDbm: Infinity, limitKind: 'eirp',
    });
  });

  it('subtracts other aggregate interference in linear power', () => {
    const range = transmitterPowerRange({ ...map, aggregateInterference: 'always' }, tx.id, [pair(tx.id, -70), pair('other', -72)]);
    const allowed = 10 * Math.log10(10 ** (-68 / 10) - 10 ** (-72 / 10));
    expect(range.maxDbm).toBeCloseTo(30 + allowed + 70, 10);
  });

  it('rejects a worst-single bound that another fixed interferer already violates', () => {
    for (const power of [-67, -60]) {
      expect(transmitterPowerRange(map, tx.id, [pair(tx.id, -70), pair('other', power)]))
        .toMatchObject({ maxDbm: -Infinity, limitedBy: rx.id, limitKind: 'threshold' });
    }
    expect(transmitterPowerRange(map, tx.id, [pair(tx.id, -70), pair('other', -68)]).maxDbm).toBe(32);
    const desired = { ...rx, objective: 'desired' as const };
    expect(transmitterPowerRange({ ...map, sensors: [tx, desired] }, tx.id,
      [pair(tx.id, -80), pair('wanted', -60, true), pair('other', -69)]))
      .toMatchObject({ maxDbm: -Infinity, limitKind: 'ci' });
  });

  it('counts unknown fixed interference with aggregation off, including at served receivers', () => {
    for (const intended of [false, true]) {
      const scenario = { ...map, sensors: [tx, { ...rx, objective: intended ? 'desired' as const : 'avoidance' as const }] };
      const range = transmitterPowerRange(scenario, tx.id,
        [pair(tx.id, -60, intended), { ...pair('other', -80), elevationKnown: false }]);
      expect(range.unknownPaths).toBe(1);
    }
  });

  it.each(['never', 'always'] as const)('includes served-link C/I in the %s minimum', aggregateInterference => {
    const desired = { ...rx, objective: 'desired' as const };
    const scenario = { ...map, sensors: [tx, desired], aggregateInterference };
    const pairs = [pair(tx.id, -60, true), pair('other', -65), pair('another', -65)];
    const range = transmitterPowerRange(scenario, tx.id, pairs);
    const interference = aggregateInterference === 'always' ? sumDbm([-65, -65]) : -65;
    expect(range.minDbm).toBeCloseTo(30 + interference + desired.requiredCiDb + 60, 10);
    const atMin = pairs.map(p => p.txId === tx.id ? { ...p, result: { ...p.result, receivedPowerDbm: p.result.receivedPowerDbm + range.minDbm! - tx.powerDbm } } : p);
    expect(assessReceiver(scenario, desired, atMin).links[0].status).toBe('Acceptable link');
  });

  it('keeps the zero-margin threshold maximum strictly below the interference threshold', () => {
    const victim = { ...rx, protectionMarginDb: 0 };
    const scenario = { ...map, sensors: [tx, victim] };
    const p = pair(tx.id, -60);
    const range = transmitterPowerRange(scenario, tx.id, [p]);
    const atMax = { ...p, result: { ...p.result, receivedPowerDbm: p.result.receivedPowerDbm + range.maxDbm - tx.powerDbm } };
    expect(pairVerdict(atMax, victim, 0)).toBe('Below interference threshold');
    expect(range.maxDbm).toBeCloseTo(25, 7);
  });

  it('reports no finite power when other sources already reach the protected limit', () => {
    for (const power of [-68, -67]) {
      expect(transmitterPowerRange({ ...map, aggregateInterference: 'always' }, tx.id, [pair(tx.id, -70), pair('other', power)]))
        .toMatchObject({ maxDbm: -Infinity, limitedBy: rx.id, limitKind: 'threshold' });
    }
  });

  it('uses the weakest known desired link for a C/I limit', () => {
    const desired = { ...rx, objective: 'desired' as const };
    const range = transmitterPowerRange({ ...map, sensors: [tx, desired] }, tx.id, [pair(tx.id, -60), pair('wanted1', -55, true), pair('wanted2', -65, true)]);
    expect(range).toMatchObject({ maxDbm: 15, limitedBy: rx.id, limitKind: 'ci' });
  });

  it('subtracts aggregate others from the C/I allowance too', () => {
    const desired = { ...rx, objective: 'desired' as const };
    const range = transmitterPowerRange({ ...map, sensors: [tx, desired], aggregateInterference: 'always' }, tx.id, [pair(tx.id, -60), pair('wanted', -65, true), pair('other', -80)]);
    expect(range.limitKind).toBe('ci');
    expect(range.maxDbm).toBeCloseTo(30 + 10 * Math.log10(10 ** (-75 / 10) - 10 ** (-80 / 10)) + 60, 10);
  });

  it('finds the largest served-link minimum and reports conflicting bounds', () => {
    const served = { ...rx, id: 'served', objective: 'desired' as const };
    const range = transmitterPowerRange({ ...map, sensors: [tx, rx, served] }, tx.id, [pair(tx.id, -60), { ...pair(tx.id, -85, true), rxId: served.id }]);
    expect(range.minDbm).toBe(45);
    expect(range.minFor).toBe(served.id);
    expect(range.minDbm!).toBeGreaterThan(range.maxDbm);
  });

  it('returns unbounded maximum without victims and null minimum without served links', () => {
    expect(transmitterPowerRange(map, tx.id, [])).toMatchObject({ maxDbm: Infinity, limitedBy: null, minDbm: null, minFor: null });
    expect(transmitterPowerRange(map, tx.id, [pair(tx.id, -70, true)])).toMatchObject({ maxDbm: Infinity, minDbm: 30 });
  });

  it('omits and counts unknown target, desired and aggregate-other paths once', () => {
    const desired = { ...rx, objective: 'desired' as const };
    const unknown = (p: PairResult) => ({ ...p, elevationKnown: false });
    expect(transmitterPowerRange(map, tx.id, [unknown(pair(tx.id, -30))])).toMatchObject({ maxDbm: Infinity, unknownPaths: 1 });
    const range = transmitterPowerRange({ ...map, sensors: [tx, desired], aggregateInterference: 'always' }, tx.id,
      [pair(tx.id, -60), unknown(pair('wanted', -40, true)), unknown(pair('other', -30))]);
    expect(range).toMatchObject({ maxDbm: 22, limitKind: 'threshold', unknownPaths: 2 });
  });

  it('preserves the reported boundary with actual terrain diffraction when power changes', () => {
    const terrainMap = { ...state.map, defaultObjective: 'avoidance' as const, useTerrainElevation: true, propagationModel: 'terrain' as const };
    const ground = (at: { lon: number }) => Math.abs(at.lon - (terrainMap.sensors[0].lon + terrainMap.sensors[1].lon) / 2) < 0.0002 ? 80 : 0;
    const txId = terrainMap.sensors[0].id;
    const before = evaluatePairs(terrainMap, state.inputs, ground);
    expect(before[0].propagationLossDb).toBeGreaterThan(0);
    const range = transmitterPowerRange(terrainMap, txId, before);
    const at = (powerDbm: number) => evaluatePairs({ ...terrainMap, sensors: terrainMap.sensors.map(s => s.id === txId ? { ...s, powerDbm } : s) }, state.inputs, ground);
    const boundary = at(range.maxDbm);
    expect(boundary[0].propagationLossDb).toBe(before[0].propagationLossDb);
    expect(assessReceiver(terrainMap, terrainMap.sensors[1], boundary).status).toBe('Below interference threshold');
    expect(assessReceiver(terrainMap, terrainMap.sensors[1], at(range.maxDbm + 0.01)).status).toBe('Marginal interference');
  });
});
const three = () => ['a', 'b', 'c'].map((id) => pair(id, -67));

describe('interference fix suggestions', () => {
  const tx = { ...state.map.sensors[0], id: 'a', name: 'T1', powerDbm: 30 };
  const other = { ...tx, id: 'b', name: 'T2' };
  const map = { ...state.map, sensors: [tx, other, rx], propagationModel: 'free-space' as const };
  const suggest = (pairs: PairResult[], scenario: MapScenario = map) => mitigations(scenario, assessReceiver(scenario, scenario.sensors.find(s => s.id === rx.id)!, pairs), pairs);

  it('clears a single-source violation exactly at the protected limit', () => {
    const pairs = [pair('a', -60)];
    const suggestions = suggest(pairs);
    const power = suggestions.find(s => s.kind === 'power')!;
    expect(power).toMatchObject({ txId: 'a', deltaDb: 8, estimate: false });
    expect(power.text).toContain('T1');
    const after = [{ ...pairs[0], result: { ...pairs[0].result, receivedPowerDbm: -60 - power.deltaDb } }];
    const assessed = assessReceiver(map, rx, after);
    expect(assessed.interferenceDbm).toBeCloseTo(assessed.limitDbm, 10);
    expect(assessed.status).toBe('Below interference threshold');
    expect(suggest(after)).toEqual([]);
    expect(suggestions.find(s => s.kind === 'frequency')).toBeDefined();
    expect(suggestions.find(s => s.kind === 'polarization')).toBeDefined();
  });

  it('orders channel change, polarization and separation after the power fix', () => {
    expect(suggest([pair('a', -60)]).map(s => s.kind)).toEqual(['power', 'frequency', 'polarization', 'distance']);
  });

  it('explains when free-space separation would exceed the map extent', () => {
    const atLimit = pair('a', -48);
    expect(suggest([{ ...atLimit, distanceM: 9000 }]).find(s => s.kind === 'distance')?.text).toContain('separation from');
    expect(suggest([{ ...atLimit, distanceM: 12_000 }]).at(-1)?.text)
      .toBe('Separation alone is not practical (it would need about 120 km).');
  });

  it.each([
    ['V', 'H'], ['H', 'V'], ['RHCP', 'LHCP'], ['LHCP', 'RHCP'],
  ] as const)('suggests switching matched %s antennas to %s at the XPD boundary', (polarization, orthogonal) => {
    const scenario = { ...map, crossPolarDiscriminationDb: 8, sensors: [{ ...tx, polarization }, { ...rx, polarization }] };
    const suggestion = suggest([pair('a', -60)], scenario).find(s => s.kind === 'polarization');
    expect(suggestion).toMatchObject({ txId: 'a', deltaDb: 8, estimate: false });
    expect(suggestion?.text).toContain(`from ${polarization} to ${orthogonal}`);
    expect(suggestion?.text).toContain(rx.name);
  });

  it('omits polarization advice for insufficient XPD and already mismatched antennas', () => {
    expect(suggest([pair('a', -60)], { ...map, crossPolarDiscriminationDb: 7.99 }).some(s => s.kind === 'polarization')).toBe(false);
    for (const polarization of ['H', 'RHCP', 'LHCP'] as const) {
      const scenario = { ...map, sensors: [{ ...tx, polarization }, rx] };
      expect(suggest([pair('a', -60)], scenario).some(s => s.kind === 'polarization')).toBe(false);
    }
  });

  it('suggests the non-overlap centre offset for simple rejection including unequal bandwidths', () => {
    const scenario = { ...map, sensors: [{ ...tx, bandwidthMhz: 10 }, { ...rx, bandwidthMhz: 40, acrDb: 8 }] };
    const frequency = suggest([pair('a', -60)], scenario).find(s => s.kind === 'frequency');
    expect(frequency).toMatchObject({ txId: 'a', deltaDb: 8, estimate: false });
    expect(Number(frequency?.text.match(/([\d.]+) MHz/)?.[1])).toBe(25);
    expect(frequency?.text).toContain(rx.name);
    const insufficient = { ...scenario, sensors: [scenario.sensors[0], { ...scenario.sensors[1], acrDb: 7.99 }] };
    expect(suggest([pair('a', -60)], insufficient).some(s => s.kind === 'frequency')).toBe(false);
  });

  it.each([[10, 20], [35, 35]])('selects the first sufficient mask step at %s MHz with a non-overlap floor', (offsetMhz, expectedOffset) => {
    const scenario: MapScenario = { ...map, rejectionModel: 'mask', sensors: [tx, { ...rx, acrDb: 100, rejectionMask: [
      { offsetMhz: 5, rejectionDb: 7.99 }, { offsetMhz, rejectionDb: 8 }, { offsetMhz: 60, rejectionDb: 40 },
    ] }] };
    const frequency = suggest([pair('a', -60)], scenario).find(s => s.kind === 'frequency');
    expect(frequency).toMatchObject({ txId: 'a', deltaDb: 8, estimate: false });
    expect(Number(frequency?.text.match(/([\d.]+) MHz/)?.[1])).toBe(expectedOffset);
  });

  it('omits frequency advice when no mask step can supply the required isolation', () => {
    const scenario: MapScenario = { ...map, rejectionModel: 'mask', sensors: [tx, { ...rx, acrDb: 100, rejectionMask: [{ offsetMhz: 20, rejectionDb: 7.99 }] }] };
    expect(suggest([pair('a', -60)], scenario).some(s => s.kind === 'frequency')).toBe(false);
  });

  it('requires additional rejection beyond isolation already included in the pair', () => {
    const path = { ...pair('a', -60), rejectionDb: 25 };
    expect(suggest([path]).some(s => s.kind === 'frequency')).toBe(false); // ACR 30 cannot add 8 dB to 25 dB.
    const scenario: MapScenario = { ...map, rejectionModel: 'mask', sensors: [tx, { ...rx, rejectionMask: [
      { offsetMhz: 20, rejectionDb: 30 }, { offsetMhz: 40, rejectionDb: 33 },
    ] }] };
    const frequency = suggest([path], scenario).find(s => s.kind === 'frequency');
    expect(Number(frequency?.text.match(/([\d.]+) MHz/)?.[1])).toBe(40);
  });

  it('uses the aggregate allowance for isolation and preserves warnings for other single-source violations', () => {
    const pairs = [pair('a', -60), pair('b', -75)];
    const limited = { ...map, crossPolarDiscriminationDb: 8, sensors: [tx, other, { ...rx, acrDb: 8 }] };
    expect(suggest(pairs, limited).some(s => s.kind === 'polarization' || s.kind === 'frequency')).toBe(false);
    const single = suggest([pair('a', -60), pair('b', -67)], { ...map, aggregateInterference: 'never' });
    for (const kind of ['frequency', 'polarization']) {
      expect(single.find(s => s.kind === kind)?.text).toContain('T2 must also be reduced');
    }
  });

  it('labels frequency changes in terrain as estimates', () => {
    const frequency = suggest([pair('a', -60)], { ...map, propagationModel: 'terrain' }).find(s => s.kind === 'frequency');
    expect(frequency?.estimate).toBe(true);
    expect(frequency?.text).toContain('terrain may differ');
  });

  it.each(['simple', 'mask'] as const)('clears an evaluated violation after applying %s frequency or polarization advice', rejectionModel => {
    const base: MapScenario = { ...state.map, defaultObjective: 'avoidance', propagationModel: 'free-space', rejectionModel,
      crossPolarDiscriminationDb: 8, sensors: [state.map.sensors[0], { ...rx, acrDb: 8, rejectionMask: [{ offsetMhz: 35, rejectionDb: 8 }] }] };
    const before = evaluatePairs(base, state.inputs, () => 0);
    const victim = { ...base.sensors[1], interferenceThresholdDbm: before[0].result.receivedPowerDbm - 5 };
    const scenario = { ...base, sensors: [base.sensors[0], victim] };
    const suggestions = mitigations(scenario, assessReceiver(scenario, victim, before), before);
    const frequency = suggestions.find(s => s.kind === 'frequency')!;
    const offset = Number(frequency.text.match(/([\d.]+) MHz/)![1]);
    const shifted = { ...scenario, sensors: [{ ...scenario.sensors[0], frequencyGhz: state.inputs.frequencyGhz + offset / 1000 }, victim] };
    expect(assessReceiver(shifted, victim, evaluatePairs(shifted, state.inputs, () => 0)).status).toBe('Below interference threshold');
    expect(suggestions.find(s => s.kind === 'polarization')?.text).toContain('from V to H');
    const crossed = { ...scenario, sensors: [{ ...scenario.sensors[0], polarization: 'H' as const }, victim] };
    expect(assessReceiver(crossed, victim, evaluatePairs(crossed, state.inputs, () => 0)).status).toBe('Below interference threshold');
  });

  it('subtracts aggregate others before suggesting a power reduction', () => {
    const pairs = [pair('a', -60), pair('b', -75)];
    const power = suggest(pairs).find(s => s.kind === 'power')!;
    const after = pairs.map(p => p.txId === power.txId ? { ...p, result: { ...p.result, receivedPowerDbm: p.result.receivedPowerDbm - power.deltaDb } } : p);
    const assessed = assessReceiver(map, rx, after);
    expect(power.deltaDb).toBeGreaterThan(8);
    expect(assessed.interferenceDbm).toBeCloseTo(assessed.limitDbm, 10);
    expect(assessed.status).toBe('Below interference threshold');
  });

  it('rounds the displayed target power down so entering it also clears the violation', () => {
    const scenario = { ...map, sensors: [{ ...tx, powerDbm: 30.006 }, other, rx] };
    const power = suggest([pair('a', -60)], scenario).find(s => s.kind === 'power')!;
    const target = Number(power.text.match(/to (-?[\d.]+) dBm/)![1]);
    expect(target).toBe(22);
    expect(assessReceiver(scenario, rx, [pair('a', -60 + target - 30.006)]).status).toBe('Below interference threshold');
  });

  it('doubles free-space distance for a 6.02 dB reduction', () => {
    const suggestions = suggest([pair('a', -68 + 20 * Math.log10(2))]);
    expect(suggestions.find(s => s.kind === 'distance')).toMatchObject({ txId: 'a', estimate: false });
    const targetM = Number(suggestions.find(s => s.kind === 'distance')!.text.match(/to ([\d.]+) m/)![1]);
    expect(targetM).toBeCloseTo(200, 1); // Display rounds upward to the next centimetre.
  });

  it('rounds the displayed distance up to keep a free-space fix within the limit', () => {
    const distance = suggest([pair('a', -67)]).find(s => s.kind === 'distance')!;
    const targetM = Number(distance.text.match(/to ([\d.]+) m/)![1]);
    expect(-67 - 20 * Math.log10(targetM / 100)).toBeLessThanOrEqual(-68);
  });

  it('labels terrain distance advice as a free-space estimate', () => {
    const distance = suggest([pair('a', -60)], { ...map, propagationModel: 'terrain' }).find(s => s.kind === 'distance')!;
    expect(distance.estimate).toBe(true);
    expect(distance.text).toContain('free-space estimate; terrain may differ');
  });

  it('names the next contributor when reducing the strongest alone cannot fix aggregate interference', () => {
    for (const power of [-68, -67]) {
      const suggestions = suggest([pair('a', -60), pair('b', power)]);
      expect(suggestions).toHaveLength(1);
      expect(suggestions[0]).toMatchObject({ kind: 'power', txId: 'a', deltaDb: Infinity });
      expect(suggestions[0].text).toMatch(/T1 alone cannot fix/);
      expect(suggestions[0].text).toContain('T2');
      expect(suggestions[0].text).not.toMatch(/Infinity|NaN/);
    }
  });

  it('uses the stricter C/I target even when threshold interference is safe', () => {
    const desired = { ...rx, objective: 'desired' as const, requiredCiDb: 15 };
    const scenario = { ...map, sensors: [tx, other, desired] };
    const pairs = [pair('a', -60, true), pair('b', -70)];
    const power = suggest(pairs, scenario).find(s => s.kind === 'power')!;
    expect(power).toMatchObject({ txId: 'b', deltaDb: 5 });
    expect(power.text).toContain('C/I');
    const after = [pairs[0], pair('b', -70 - power.deltaDb)];
    expect(assessReceiver(scenario, desired, after).links[0].status).toBe('Acceptable link');
  });

  it('uses worst single power when aggregation is off and explains other violating sources', () => {
    const suggestions = suggest([pair('a', -60), pair('b', -67)], { ...map, aggregateInterference: 'never' });
    expect(suggestions[0]).toMatchObject({ kind: 'power', deltaDb: 8 });
    expect(suggestions[0].text).toContain('T2');
  });

  it('returns no confident suggestions with missing or invalid relevant predictions', () => {
    const bad = { ...pair('b', -30), elevationKnown: false };
    expect(suggest([pair('a', -60), bad])).toEqual([]);
    expect(suggest([pair('a', -60), { ...bad, elevationKnown: true, result: { ...bad.result, valid: false } }])).toEqual([]);
    expect(suggest([pair('a', NaN)])).toEqual([]);
  });

  it('does not use unknown desired links as C/I targets', () => {
    const desired = { ...rx, objective: 'desired' as const };
    const scenario = { ...map, sensors: [tx, other, desired] };
    expect(suggest([{ ...pair('a', -60, true), elevationKnown: false }, pair('b', -70)], scenario)).toEqual([]);
  });
});

describe('receiver interference assessment', () => {
  it('sums three -67 dBm interferers to -62.23 dBm for avoidance', () => {
    const a = assessReceiver(state.map, rx, three());
    expect(a.aggregate).toBe(true);
    expect(a.interferenceDbm).toBeCloseTo(-62.2288, 4);
    expect(a.status).toBe('Possible interference');
    expect(a.contributors.map((c) => c.share)).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });

  it('uses the worst single interferer when aggregate is never', () => {
    const a = assessReceiver({ ...state.map, aggregateInterference: 'never' }, rx, three());
    expect(a.interferenceDbm).toBe(-67);
    expect(a.status).toBe('Marginal interference');
  });

  it('uses worst single for desired receivers in objective mode', () => {
    const desired = { ...rx, objective: 'desired' as const };
    expect(assessReceiver(state.map, desired, three()).interferenceDbm).toBe(-67);
    expect(usesAggregate({ ...state.map, aggregateInterference: 'always' }, desired)).toBe(true);
    expect(usesAggregate({ ...state.map, defaultObjective: 'avoidance' }, { ...rx, objective: 'default' })).toBe(true);
  });

  it.each([
    [-68, 'Below interference threshold'], [-67.9, 'Marginal interference'], [-65, 'Possible interference'],
  ] as const)('judges the protected boundary at %s dBm', (power, status) => {
    expect(pairVerdict(pair('a', power), rx, 3)).toBe(status);
    expect(assessReceiver(state.map, rx, [pair('a', power)]).status).toBe(status);
  });

  it('marks a desired link interfered below its required C/I, retaining equality', () => {
    const pairs = [pair('wanted', -60, true), pair('other', -68)];
    const desired = { ...rx, objective: 'desired' as const };
    expect(assessReceiver(state.map, desired, pairs).links[0]).toEqual({ txId: 'wanted', ciDb: 8, status: 'Interfered link' });
    expect(assessReceiver(state.map, { ...desired, requiredCiDb: 8 }, pairs).links[0].status).toBe('Acceptable link');
    expect(assessReceiver(state.map, desired, [pair('wanted', -60, true, 'Weak link'), pair('other', -68)]).links[0].status).toBe('Interfered link');
  });

  it('preserves No link and Invalid input under interference', () => {
    for (const status of ['No link', 'Invalid input'] as const) {
      expect(assessReceiver(state.map, rx, [pair('wanted', -90, true, status), pair('other', -50)]).links[0].status).toBe(status);
    }
  });

  it('omits unknown interferers and counts their paths', () => {
    const unknown = { ...pair('unknown', -30), elevationKnown: false };
    const a = assessReceiver(state.map, rx, [pair('known', -70), unknown]);
    expect(a.unknownPaths).toBe(1);
    expect(a.interferenceDbm).toBe(-70);
    expect(a.contributors.map((c) => c.txId)).toEqual(['known']);
    expect(pairVerdict(unknown, rx, 3)).toBe('Invalid input');
  });

  it('honors receiver margin overrides including zero', () => {
    expect(effectiveMarginDb(state.map, rx)).toBe(3);
    expect(effectiveMarginDb(state.map, { ...rx, protectionMarginDb: 0 })).toBe(0);
    expect(assessReceiver(state.map, { ...rx, protectionMarginDb: 5 }, [pair('a', -69)]).status).toBe('Marginal interference');
  });

  it('preserves no-interferer link status and gives infinite C/I', () => {
    const a = assessReceiver(state.map, rx, [pair('wanted', -60, true)]);
    expect(a.interferenceDbm).toBe(-Infinity);
    expect(a.status).toBe('Below interference threshold');
    expect(a.links[0]).toEqual({ txId: 'wanted', status: 'Acceptable link', ciDb: Infinity });
  });

  it('sorts contributors by power with shares of total power and keeps summary link ordering', () => {
    const pairs = [pair('weak', -80), pair('strong', -70), pair('z', -60, true), pair('a', -60, true)];
    const a = assessReceiver(state.map, rx, pairs);
    expect(a.contributors.map((c) => c.txId)).toEqual(['strong', 'weak']);
    expect(a.contributors[0].share).toBeCloseTo(10 / 11);
    expect(a.links.map((l) => l.txId)).toEqual(receiverSummary(pairs, rx.id).links.map((l) => l.txId));
  });

  it('assesses receivers only and isolates their pairs', () => {
    const other = { ...rx, id: 'other' };
    const map = { ...state.map, sensors: [state.map.sensors[0], rx, other] };
    const all = assessAll(map, [pair('a', -70), { ...pair('a', -40), rxId: other.id }]);
    expect(all.size).toBe(2);
    expect(all.get(rx.id)?.interferenceDbm).toBe(-70);
    expect(all.get(other.id)?.interferenceDbm).toBe(-40);
  });

  it('sums finite powers stably and ignores non-finite values', () => {
    expect(sumDbm([])).toBe(-Infinity);
    expect(sumDbm([NaN, Infinity, -Infinity])).toBe(-Infinity);
    expect(sumDbm([-70, NaN, -70])).toBeCloseTo(-66.9897, 4);
    expect(sumDbm([4000, 4000])).toBeCloseTo(4003.0103, 4);
  });

  it('rejects invalid individual pair powers', () => {
    expect(pairVerdict(pair('a', NaN), rx, 3)).toBe('Invalid input');
    expect(pairVerdict({ ...pair('a', -70), result: { ...pair('a', -70).result, valid: false } }, rx, 3)).toBe('Invalid input');
  });

  it('selects the worst assessed link with No link above Interfered above Weak', () => {
    const pairs = [pair('strong', -60, true), pair('weak', -85, true, 'Weak link'), pair('missing', -90, true, 'No link')];
    const a = assessReceiver(state.map, rx, [...pairs, pair('other', -68)]);
    expect(worstAssessedLink(a, pairs)?.txId).toBe('missing');
    expect(worstAssessedLink(a, pairs.slice(0, 2))?.txId).toBe('strong');
    expect(worstAssessedLink(a, [])).toBeUndefined();
  });
});

describe('rotate suggestion', () => {
  const model = { id: 'sec', name: 'Sector', kind: 'sector' as const, gainDbi: 15, beamwidthDeg: 65, verticalBeamwidthDeg: 90, frontToBackDb: 25 };
  /** Sector Tx at the origin aimed north at the served receiver; the victim sits at (victimX, 0). */
  const build = (victimX: number, opts: { omni?: boolean; strictServed?: boolean; thresholdCutDb?: number } = {}) => {
    const base = state.map.sensors;
    const tx = { ...base[0], id: 'tx', name: 'T2', ...offsetLatLon(SG_REFERENCE, 0, 0), antenna: { modelId: opts.omni ? 'omni' : 'sec', azimuthDeg: 0, downtiltDeg: 0, aimAtId: null } };
    const served = { ...base[1], id: 'served', name: 'R2', ...offsetLatLon(SG_REFERENCE, 0, 500), objective: 'desired' as const };
    const victim = { ...base[1], id: 'victim', name: 'R1', ...offsetLatLon(SG_REFERENCE, victimX, 0), objective: 'avoidance' as const, desiredTxIds: 'auto' as const };
    const scenario = (s: typeof served, v: typeof victim): MapScenario => ({ ...state.map, sensors: [tx, s, v], antennaModels: [model], propagationModel: 'free-space', useTerrainElevation: false, aggregateInterference: 'never' });
    let map = scenario(served, victim);
    const before = evaluatePairs(map, state.inputs, () => 0);
    const atVictim = before.find(p => p.rxId === 'victim')!.result.receivedPowerDbm;
    const atServed = before.find(p => p.rxId === 'served')!.result.receivedPowerDbm;
    const v2 = { ...victim, protectionMarginDb: 0, interferenceThresholdDbm: atVictim - (opts.thresholdCutDb ?? 1.5) };
    const s2 = opts.strictServed ? { ...served, sensitivityDbm: atServed - served.fadeMarginTargetDb - 0.001 } : served;
    map = scenario(s2, v2);
    const pairs = evaluatePairs(map, state.inputs, () => 0);
    const a = assessReceiver(map, v2, pairs);
    return { map, pairs, a, list: mitigations(map, a, pairs) };
  };

  it('rotates a back-lobe sector away from the victim while the served link holds', () => {
    const { map, pairs, a, list } = build(500);
    expect(a.status).not.toBe('Below interference threshold');
    const rot = list.find(s => s.kind === 'rotate')!;
    expect(rot).toMatchObject({ txId: 'tx', estimate: false });
    expect(rot.text).toMatch(/^Rotate T2's antenna \d+° anticlockwise \(to \d+°\)/);
    expect(rot.deltaDb).toBeGreaterThan(0);
    expect(list.indexOf(rot)).toBe(list.findIndex(s => s.kind === 'power') + 1);
    // Applying the suggested azimuth really clears the victim and keeps the served link.
    const turned = { ...map, sensors: map.sensors.map(s => s.id === 'tx' ? { ...s, antenna: { ...s.antenna, azimuthDeg: rot.azimuthDeg! } } : s) };
    const after = evaluatePairs(turned, state.inputs, () => 0);
    const victim = turned.sensors.find(s => s.id === 'victim')!;
    expect(assessReceiver(turned, victim, after).interferenceDbm).toBeLessThanOrEqual(a.limitDbm + 1e-9);
    expect(a.interferenceDbm - assessReceiver(turned, victim, after).interferenceDbm).toBeCloseTo(rot.deltaDb, 6);
    const served = turned.sensors.find(s => s.id === 'served')!;
    expect(after.find(p => p.rxId === 'served')!.result.receivedPowerDbm).toBeGreaterThanOrEqual(served.sensitivityDbm + served.fadeMarginTargetDb);
    // One degree less would not have been enough.
    const smaller = rot.azimuthDeg! > 180 ? rot.azimuthDeg! + 1 : rot.azimuthDeg! - 1;
    const short = { ...map, sensors: map.sensors.map(s => s.id === 'tx' ? { ...s, antenna: { ...s.antenna, azimuthDeg: smaller % 360 } } : s) };
    expect(assessReceiver(short, victim, evaluatePairs(short, state.inputs, () => 0)).interferenceDbm).toBeGreaterThan(a.limitDbm);
    expect(pairs.length).toBe(2);
  });

  it('turns clockwise when the victim is on the other side', () => {
    const rot = build(-500).list.find(s => s.kind === 'rotate')!;
    expect(rot.text).toMatch(/^Rotate T2's antenna \d+° clockwise \(to \d+°\)/);
    expect(rot.azimuthDeg).toBeGreaterThan(0);
    expect(rot.azimuthDeg).toBeLessThan(180);
  });

  it('gives no rotate suggestion when every clearing azimuth breaks the served link', () => {
    const { list } = build(500, { strictServed: true });
    expect(list.some(s => s.kind === 'rotate')).toBe(false);
    expect(list.some(s => s.kind === 'power')).toBe(true);
  });

  it('gives no rotate suggestion for an omni transmitter', () => {
    const { a, list } = build(500, { omni: true });
    expect(a.interferenceDbm).toBeGreaterThan(a.limitDbm);
    expect(list.some(s => s.kind === 'rotate')).toBe(false);
  });

  it('gives no rotate suggestion when even the back lobe cannot clear the victim', () => {
    expect(build(500, { thresholdCutDb: 40 }).list.some(s => s.kind === 'rotate')).toBe(false);
  });
});

describe('power advice and the EIRP limit', () => {
  const build = () => {
    const base: MapScenario = { ...state.map, defaultObjective: 'avoidance', propagationModel: 'free-space', sensors: [state.map.sensors[0], rx] };
    const before = evaluatePairs(base, state.inputs, () => 0);
    const victim = { ...rx, interferenceThresholdDbm: before[0].result.receivedPowerDbm - 5 };
    const scenario = { ...base, sensors: [base.sensors[0], victim] };
    const tx = scenario.sensors[0];
    const advise = (eirpLimitDbm?: number) => mitigations(scenario, assessReceiver(scenario, victim, before), before, eirpLimitDbm).find(s => s.kind === 'power')!;
    const eirpLimitFor = (maxPowerDbm: number) => maxPowerDbm + effectiveGainDbi(scenario, tx) - tx.cableLossDb;
    return { tx, scenario, advise, eirpLimitFor };
  };
  const suggestedPower = (text: string) => Number(text.match(/to (-?[\d.]+) dBm/)![1]);

  it('caps the suggested power at the EIRP limit when the limit is lower', () => {
    const { tx, scenario, advise, eirpLimitFor } = build();
    const uncapped = advise();
    const capDbm = suggestedPower(uncapped.text) - 4;
    const capped = advise(eirpLimitFor(capDbm));
    expect(capped.text).toContain('and the EIRP limit');
    expect(suggestedPower(capped.text)).toBeLessThanOrEqual(maxTxPowerForEirp(eirpLimitFor(capDbm), tx.cableLossDb, effectiveGainDbi(scenario, tx)));
    expect(capped.deltaDb).toBeGreaterThan(uncapped.deltaDb);
  });

  it('leaves the advice unchanged when the EIRP limit is higher', () => {
    const { advise, eirpLimitFor } = build();
    const uncapped = advise();
    const loose = advise(eirpLimitFor(suggestedPower(uncapped.text) + 10));
    expect(loose.text).toBe(uncapped.text);
    expect(loose.text).not.toContain('EIRP');
  });
});
