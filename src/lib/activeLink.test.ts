import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE } from '../data/defaults';
import type { MapScenario, Sensor, SensorRole } from '../types';
import { activeElevationKnown, activeInputs, activePair, applyInputEdit, zoneReceiver, type LinkState } from './activeLink';
import { withBuildings } from './buildings';
import { newSectorModel } from './antenna';
import { calculateLink } from './rf';
import type { GroundAt } from './elevation';
import { offsetLatLon, SG_REFERENCE, toLocalM } from './geo';
import { assessReceiver, pairVerdict } from './interference';
import { addSensor, createSensor, evaluatePairs, receiverSummary } from './sensors';

const flat: GroundAt = () => 0;
const place = (sensors: Sensor[], role: SensorRole, dx: number, dy = 0) => addSensor(sensors, createSensor(sensors, role, offsetLatLon(SG_REFERENCE, dx, dy), DEFAULT_STATE.inputs));
const map = (sensors: Sensor[], extra: Partial<MapScenario> = {}): MapScenario => ({ sensors, antennaModels: [], selectedId: null, zonesForRxId: 'auto', defaultObjective: 'desired', propagationModel: 'free-space', useTerrainElevation: false, protectionMarginDb: 3, aggregateInterference: 'objective', rejectionModel: 'simple', crossPolarDiscriminationDb: 15, buildings: false, ...extra });
const state = (m: MapScenario): LinkState => ({ inputs: { ...DEFAULT_STATE.inputs }, map: m });

// T1 at 0, T2 at 3000, R1 at 500 (→T1), R2 at 2600 (→T2), R3 at 900 (→T1)
let sensors = place([], 'tx', 0);
sensors = place(sensors, 'tx', 3000);
sensors = place(sensors, 'rx', 500);
sensors = place(sensors, 'rx', 2600);
sensors = place(sensors, 'rx', 900);
const [T1, T2, R1, R2, R3] = sensors;

describe('active link', () => {
  it('edits an explicit active transmitter frequency without changing the scenario default', () => {
    const s = state(map([{ ...T1, frequencyGhz: 2.4 }, R1], { selectedId: R1.id }));
    expect(activeInputs(s, flat).frequencyGhz).toBe(2.4);
    const edited = applyInputEdit(s, 'frequencyGhz', 2.5, flat);
    expect(edited.ok && edited.state.map.sensors[0].frequencyGhz).toBe(2.5);
    expect(edited.ok && edited.state.inputs.frequencyGhz).toBe(s.inputs.frequencyGhz);
  });
  it('edits the shared frequency when the active transmitter inherits it', () => {
    const s = state(map([T1, R1], { selectedId: R1.id }));
    const edited = applyInputEdit(s, 'frequencyGhz', 2.5, flat);
    expect(edited.ok && edited.state.inputs.frequencyGhz).toBe(2.5);
    expect(edited.ok && edited.state.map.sensors[0].frequencyGhz).toBe('default');
  });
  it('uses the strongest desired transmitter for the selected receiver, not the nearest or first', () => {
    const m = map([T1, { ...T2, powerDbm: T2.powerDbm + 30 }, { ...R1, desiredTxIds: [T1.id, T2.id] }], { selectedId: R1.id });
    const strongest = receiverSummary(evaluatePairs(m, DEFAULT_STATE.inputs, flat), R1.id).links[0];
    expect(strongest.txId).toBe(T2.id);
    expect(activePair(m, flat, DEFAULT_STATE.inputs)?.tx.id).toBe(strongest.txId);
    expect(activeInputs(state(m), flat).txId).toBe(T2.name);
    const edited = applyInputEdit(state(m), 'txGainDbi', 20, flat);
    expect(edited.ok && edited.state.map.sensors.find((s) => s.id === T2.id)?.gainDbi).toBe(20);
  });

  it('uses the strongest desired link when falling back to the first receiver', () => {
    const m = map([T1, { ...T2, powerDbm: T2.powerDbm + 30 }, { ...R1, desiredTxIds: [T1.id, T2.id] }]);
    expect(activePair(m, flat, DEFAULT_STATE.inputs)?.tx.id).toBe(T2.id);
  });

  it('serves a transmitter to every receiver that lists it, including second choices', () => {
    const m = map([T1, T2, { ...R1, desiredTxIds: [T2.id, T1.id] }, { ...R2, desiredTxIds: [T2.id, T1.id] }]);
    expect(zoneReceiver({ ...m, zonesForRxId: R2.id }, T2.id, flat)).toMatchObject({ rx: { id: R2.id }, reason: 'linked' });
    expect(zoneReceiver({ ...m, selectedId: R1.id }, T2.id, flat)).toMatchObject({ rx: { id: R1.id }, reason: 'linked' });
    expect(activePair({ ...m, selectedId: T2.id }, flat, DEFAULT_STATE.inputs)).toMatchObject({ tx: { id: T2.id }, rx: { id: R2.id } });
  });

  it('breaks equal-power ties by transmitter id consistently with receiverSummary', () => {
    const m = map([{ ...T2, lat: T1.lat, lon: T1.lon }, T1, { ...R1, desiredTxIds: [T2.id, T1.id] }], { selectedId: R1.id });
    expect(activePair(m, flat, DEFAULT_STATE.inputs)?.tx.id).toBe(T1.id);
  });

  it('uses terrain loss and shared frequency when choosing the strongest desired link', () => {
    const m = map([T1, T2, { ...R1, desiredTxIds: [T1.id, T2.id] }], { selectedId: R1.id, propagationModel: 'terrain', useTerrainElevation: true });
    const ridge: GroundAt = p => p.lon > SG_REFERENCE.lon + .001 && p.lon < SG_REFERENCE.lon + .003 ? 30 : 0;
    const low = { ...DEFAULT_STATE.inputs, frequencyGhz: .1 };
    const high = { ...DEFAULT_STATE.inputs, frequencyGhz: 10 };
    const advantage = (inputs: typeof low) => {
      const pairs = evaluatePairs(m, inputs, ridge);
      return pairs[0].result.receivedPowerDbm - pairs[1].result.receivedPowerDbm;
    };
    const powerBoost = -(advantage(low) + advantage(high)) / 2;
    const tuned = { ...m, sensors: m.sensors.map((s) => s.id === T1.id ? { ...s, powerDbm: s.powerDbm + powerBoost } : s) };
    const strongestLow = receiverSummary(evaluatePairs(tuned, low, ridge), R1.id).links[0];
    const strongestHigh = receiverSummary(evaluatePairs(tuned, high, ridge), R1.id).links[0];
    expect(strongestLow.txId).not.toBe(strongestHigh.txId);
    expect(activePair(tuned, ridge, low)?.tx.id).toBe(strongestLow.txId);
    expect(activePair(tuned, ridge, high)?.tx.id).toBe(strongestHigh.txId);
    expect(activeInputs({ map: tuned, inputs: high }, ridge).txId).toBe(tuned.sensors.find((s) => s.id === strongestHigh.txId)?.name);
  });

  it('keeps a finite desired pair ahead of a path with missing terrain', () => {
    const m = map([T1, T2, { ...R1, desiredTxIds: [T1.id, T2.id] }], { selectedId: R1.id, propagationModel: 'terrain', useTerrainElevation: true });
    const missing: GroundAt = p => p.lon < SG_REFERENCE.lon + .001 ? null : 0;
    expect(activePair(m, missing, DEFAULT_STATE.inputs)?.tx.id).toBe(T2.id);
    expect(activeElevationKnown(state(m), missing)).toBe(true);
  });

  it('keeps avoidance lists for later and falls back to the nearest transmitter when all paths are unknown', () => {
    const rx: Sensor = { ...R1, desiredTxIds: [T2.id], objective: 'avoidance' };
    const m = map([T1, { ...T2, powerDbm: T2.powerDbm + 30 }, rx], { selectedId: R1.id, useTerrainElevation: true });
    const missing: GroundAt = () => null;
    expect(activePair(m, missing, DEFAULT_STATE.inputs)?.tx.id).toBe(T1.id);
    expect(zoneReceiver(m, T2.id, flat)?.reason).toBe('nearest');
    expect(activePair({ ...m, sensors: [T1, T2, { ...rx, objective: 'desired' }] }, flat, DEFAULT_STATE.inputs)?.tx.id).toBe(T2.id);
    expect(rx.desiredTxIds).toEqual([T2.id]);
  });

  it('ranks avoidance paths after channel rejection and updates the active pair after an ACR edit', () => {
    const near = { ...T1, frequencyGhz: 2.7 };
    const far = { ...T2, frequencyGhz: 2.6 };
    const rx: Sensor = { ...R1, frequencyGhz: 2.6, acrDb: 40, objective: 'avoidance' };
    const m = map([near, far, rx], { selectedId: rx.id });
    const shared = DEFAULT_STATE.inputs;
    const pairs = evaluatePairs(m, shared, flat);
    expect(pairs[0].distanceM).toBeLessThan(pairs[1].distanceM);
    expect(pairs[0].rejectionDb).toBe(40);
    expect(activePair(m, flat, shared, null, pairs)?.tx.id).toBe(far.id);
    expect(activeInputs(state(m), flat).txId).toBe(far.name);
    expect(activePair(m, flat, shared, { rxId: rx.id, txId: near.id, scope: 'pair' })?.tx.id).toBe(near.id);

    const retuned = { ...m, sensors: [near, far, { ...rx, acrDb: 0 }] };
    expect(activePair(retuned, flat, shared)?.tx.id).toBe(near.id);
    const desired = { ...m, sensors: [near, far, { ...rx, objective: 'desired' as const, desiredTxIds: [near.id] }] };
    expect(activePair(desired, flat, shared)?.tx.id).toBe(near.id);
  });

  it('uses the strongest contributor when each path passes but aggregate interference exceeds the threshold', () => {
    const rx: Sensor = { ...R1, objective: 'avoidance', interferenceThresholdDbm: -100, protectionMarginDb: 0 };
    const m = map([T1, T2, rx], { selectedId: rx.id });
    const shared = DEFAULT_STATE.inputs;
    const powers = [-102, -101];
    const initial = evaluatePairs(m, shared, flat);
    m.sensors = [T1, T2].map((tx, i) => ({ ...tx, powerDbm: tx.powerDbm + powers[i] - initial[i].result.receivedPowerDbm })).concat(rx);
    const pairs = evaluatePairs(m, shared, flat);
    expect(pairs.map(p => pairVerdict(p, rx, 0))).toEqual(['Below interference threshold', 'Below interference threshold']);
    expect(assessReceiver(m, rx, pairs).status).toBe('Possible interference');
    expect(activePair(m, flat, shared, null, pairs)?.tx.id).toBe(T2.id);
  });

  it('picks the active pair from the selection', () => {
    expect(activePair(map(sensors, { selectedId: R2.id }), flat, DEFAULT_STATE.inputs)).toMatchObject({ tx: { id: T2.id }, rx: { id: R2.id } });
    expect(activePair(map(sensors, { selectedId: T1.id }), flat, DEFAULT_STATE.inputs)).toMatchObject({ tx: { id: T1.id }, rx: { id: R1.id } });
    expect(activePair(map(sensors), flat, DEFAULT_STATE.inputs)).toMatchObject({ tx: { id: T1.id }, rx: { id: R1.id } });
    expect(activePair(map([T1, T2]), flat, DEFAULT_STATE.inputs)).toBeNull();
  });

  it('chooses the zone receiver', () => {
    expect(zoneReceiver(map(sensors), T1.id, flat)).toMatchObject({ rx: { id: R1.id }, reason: 'linked' });
    expect(zoneReceiver(map(sensors, { zonesForRxId: R3.id }), T1.id, flat)).toMatchObject({ rx: { id: R3.id }, reason: 'linked' });
    expect(zoneReceiver(map(sensors, { zonesForRxId: R2.id }), T1.id, flat)).toMatchObject({ rx: { id: R1.id }, reason: 'linked' });
    const lonely = [T1, T2, { ...R1, desiredTxIds: [T2.id] }];
    expect(zoneReceiver(map(lonely), T1.id, flat)).toMatchObject({ rx: { id: R1.id }, reason: 'nearest' });
    expect(zoneReceiver(map([T1]), T1.id, flat)).toBeNull();
  });

  it('exposes the active pair as calculator inputs', () => {
    const inputs = activeInputs(state(map(sensors, { selectedId: R1.id })), flat);
    expect(inputs.txId).toBe('T1');
    expect(inputs.rxId).toBe('R1');
    expect(inputs.distanceM).toBeCloseTo(500, 6);
  });

  it('reports whether the active link has known ground elevation', () => {
    const s = state(map(sensors, { selectedId: R1.id, useTerrainElevation: true }));
    expect(activeElevationKnown(s, () => null)).toBe(false);
    expect(activeElevationKnown(s, () => 12)).toBe(true);
    expect(activeElevationKnown({ ...s, map: { ...s.map, useTerrainElevation: false } }, () => null)).toBe(true);
  });

  it('matches pair evaluation for a downtilted sector at unequal antenna elevations', () => {
    const model = { ...newSectorModel([]), verticalBeamwidthDeg: 8 };
    const tx = { ...T1, aglM: 20, antenna: { ...T1.antenna, modelId: model.id, azimuthDeg: 90, downtiltDeg: 12 } };
    const m = map([tx, R1], { selectedId: R1.id, antennaModels: [model], useTerrainElevation: true });
    const ground: GroundAt = p => p.lon === tx.lon ? 80 : 0;
    const [pair] = evaluatePairs(m, DEFAULT_STATE.inputs, ground);
    expect(calculateLink(activeInputs(state(m), ground), 'desired').receivedPowerDbm).toBeCloseTo(pair.result.receivedPowerDbm, 10);
  });

  it('reports missing terrain between known endpoints but allows free-space results', () => {
    const m = map([T1, R1], { selectedId: R1.id, useTerrainElevation: true, propagationModel: 'terrain' });
    const gap: GroundAt = p => p.lon > T1.lon && p.lon < R1.lon ? null : 0;
    expect(activeElevationKnown(state(m), gap)).toBe(false);
    expect(activeElevationKnown(state({ ...m, propagationModel: 'free-space' }), gap)).toBe(true);
  });

  it('falls back to the stored inputs without a pair', () => {
    const s = state(map([T1]));
    expect(activeInputs(s, flat)).toEqual(s.inputs);
  });

  it('writes calculator edits back to sensors and shared settings', () => {
    const s = state(map(sensors, { selectedId: R1.id }));
    const gain = applyInputEdit(s, 'txGainDbi', 20, flat);
    expect(gain.ok && gain.state.map.sensors.find((x) => x.id === T1.id)?.gainDbi).toBe(20);
    const freq = applyInputEdit(s, 'frequencyGhz', 2.4, flat);
    expect(freq.ok && freq.state.inputs.frequencyGhz).toBe(2.4);
    const name = applyInputEdit(s, 'rxId', 'Depot', flat);
    expect(name.ok && name.state.map.sensors.find((x) => x.id === R1.id)?.name).toBe('Depot');
  });

  it('moves Tx to a typed separation, keeping Rx fixed', () => {
    const s = state(map(sensors, { selectedId: R1.id }));
    const moved = applyInputEdit(s, 'distanceM', 1000, flat);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(activeInputs(moved.state, flat).distanceM).toBeCloseTo(1000, 6);
    expect(moved.state.map.sensors.find((x) => x.id === R1.id)).toEqual(R1);
    expect(toLocalM(moved.state.map.sensors.find((x) => x.id === T1.id)!).xM).toBeCloseTo(-500, 6);
  });

  it("rejects an impossible separation with the solver's reason", () => {
    const tall = sensors.map((x) => x.id === T1.id ? { ...x, aglM: 300 } : x);
    const result = applyInputEdit(state(map(tall, { selectedId: R1.id })), 'distanceM', 100, flat);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/at least 290/);
  });
});

it('uses selected avoidance receiver for zones and exposes its comparison pair', () => {
  const m = map(sensors.map(s => s.id === R3.id ? { ...s, objective: 'avoidance' as const } : s), { selectedId: R3.id });
  expect(zoneReceiver(m, T1.id, flat)?.rx.id).toBe(R3.id);
  expect(activePair(m, flat, DEFAULT_STATE.inputs)?.rx.id).toBe(R3.id);
});
it('active inputs include the same terrain loss as pair evaluation', async () => {
  const { evaluatePairs } = await import('./sensors');
  const m = map(sensors, { selectedId: R1.id, propagationModel: 'terrain', useTerrainElevation: true });
  const ridge: GroundAt = p => p.lon > SG_REFERENCE.lon + .001 && p.lon < SG_REFERENCE.lon + .003 ? 30 : 0;
  const pair = evaluatePairs(m, DEFAULT_STATE.inputs, ridge).find(p => p.rxId === R1.id && p.intended)!;
  expect(activeInputs(state(m), ridge).otherLossDb).toBeCloseTo(DEFAULT_STATE.inputs.otherLossDb + pair.propagationLossDb, 10);
});

describe('pinned transmitter', () => {
  const m = map([T1, { ...T2, powerDbm: T2.powerDbm + 30 }, { ...R1, desiredTxIds: [T1.id, T2.id] }], { selectedId: R1.id });
  const pin = { rxId: R1.id, txId: T2.id };

  it('keeps a comparison pair available when a selected transmitter serves no receiver', () => {
    const avoidance = map([T1, { ...R1, objective: 'avoidance' }], { selectedId: T1.id });
    expect(activePair(avoidance, flat, DEFAULT_STATE.inputs)).toMatchObject({ tx: T1, rx: { id: R1.id } });
  });

  it('keeps editing the pinned transmitter after the edit would re-rank the strongest link', () => {
    const first = applyInputEdit(state(m), 'transmitPowerDbm', -40, flat, pin);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(activePair(first.state.map, flat, first.state.inputs)?.tx.id).toBe(T1.id);
    expect(activePair(first.state.map, flat, first.state.inputs, pin)?.tx.id).toBe(T2.id);
    const second = applyInputEdit(first.state, 'transmitPowerDbm', -30, flat, pin);
    const sensorsAfter = second.ok ? second.state.map.sensors : [];
    expect(sensorsAfter.find((s) => s.id === T2.id)?.powerDbm).toBe(-30);
    expect(sensorsAfter.find((s) => s.id === T1.id)?.powerDbm).toBe(T1.powerDbm);
  });

  it('ignores a pin that is not one of the receiver’s desired transmitters', () => {
    const only1 = map([T1, T2, { ...R1, desiredTxIds: [T1.id] }], { selectedId: R1.id });
    expect(activePair(only1, flat, DEFAULT_STATE.inputs, pin)?.tx.id).toBe(T1.id);
  });

  it('ignores a pin held for a different receiver', () => {
    expect(activePair(m, flat, DEFAULT_STATE.inputs, { rxId: R2.id, txId: T1.id })?.tx.id).toBe(T2.id);
  });

  it('lets a matrix pair pin inspect and edit an interferer outside the desired set', () => {
    const only1 = map([T1, T2, { ...R1, desiredTxIds: [T1.id] }], { selectedId: R1.id });
    const matrixPin = { ...pin, scope: 'pair' as const };
    expect(activePair(only1, flat, DEFAULT_STATE.inputs, matrixPin)?.tx.id).toBe(T2.id);
    const edited = applyInputEdit(state(only1), 'transmitPowerDbm', -30, flat, matrixPin);
    expect(edited.ok && edited.state.map.sensors.find(s => s.id === T2.id)?.powerDbm).toBe(-30);
    const removed = { ...only1, sensors: only1.sensors.filter(s => s.id !== T2.id) };
    expect(activePair(removed, flat, DEFAULT_STATE.inputs, matrixPin)?.tx.id).toBe(T1.id);
  });
});

describe('strongest link with unknown ground', () => {
  it('prefers a known-elevation transmitter over a stronger one whose ground is unknown', () => {
    const strong = { ...T2, powerDbm: T2.powerDbm + 30 };
    const m = map([T1, strong, { ...R1, desiredTxIds: [T1.id, T2.id] }], { selectedId: R1.id, useTerrainElevation: true });
    const groundAt: GroundAt = (p) => (p.lat === T2.lat && p.lon === T2.lon ? null : 0);
    expect(activePair(m, groundAt, DEFAULT_STATE.inputs)?.tx.id).toBe(T1.id);
    expect(activePair(m, flat, DEFAULT_STATE.inputs)?.tx.id).toBe(T2.id);
  });
});

it('uses the roof at the candidate position to apply a 125 m slant range', () => {
  const tx = { ...T1, ...offsetLatLon(SG_REFERENCE, 200, 0), aglM: 10 };
  const rx = { ...R1, ...SG_REFERENCE, aglM: 10, mount: 'street' } as const;
  const state = { inputs: DEFAULT_STATE.inputs, map: map([{ ...tx, mount: 'roof' }, rx], {
    selectedId: rx.id, propagationModel: 'terrain', buildings: true, useTerrainElevation: false,
  }) };
  const origin = toLocalM(rx);
  const groundAt = withBuildings(flat, p => toLocalM(p).xM - origin.xM < 150 ? 100 : 0);
  const edited = applyInputEdit(state, 'distanceM', 125, groundAt);
  if (!edited.ok) throw new Error(edited.reason);
  expect(activeInputs(edited.state, groundAt).distanceM).toBeCloseTo(125, 2);
  expect(applyInputEdit(state, 'distanceM', 75, groundAt).ok).toBe(false);
});
