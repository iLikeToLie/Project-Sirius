import { describe, expect, it } from 'vitest';
import { freshDefaultState } from '../data/defaults';
import { activeLinkDetails, linkedObjective, manualLinkDetails } from './activeLink';
import { bearingDeg, newSectorModel, OMNI_MODEL_ID } from './antenna';
import { applyPushChanges, buildPushChanges, editStandaloneInput, pullSnapshot, standaloneCalculator, updateStandalone } from './calculatorWorkspace';
import { calculateLink } from './rf';
import { evaluatePairs, separationM } from './sensors';
import { validateImport } from './state';
import { withBuildings } from './buildings';
import { toLocalM } from './geo';
import { WORLD_LIMIT_M } from './terrain';

const flat = () => 0;
const pulledAt = '2026-12-11T12:00:00.000Z';

describe('standalone Calculator', () => {
  it('migrates schema 10 inputs, objective and manual settings without changing the linked pair', () => {
    const state = freshDefaultState();
    const { standalone: _standalone, ...calculator } = state.calculator!;
    const raw = { ...state, schemaVersion: 10, linkObjective: 'avoidance', calculator: {
      ...calculator, noiseFigureDb: 9, channel: { ...calculator.channel!, enabled: true, rxCentreMhz: 2440 },
    }, inputs: { ...state.inputs, frequencyGhz: 2.4, otherLossDb: 7 } };
    const migrated = validateImport(raw)!;
    const manual = standaloneCalculator(migrated);

    expect(migrated.schemaVersion).toBe(11);
    expect(manual.inputs).toEqual(raw.inputs);
    expect(manual.inputs).not.toBe(migrated.inputs);
    expect(manual.objective).toBe('avoidance');
    expect(manual.channel).toEqual(raw.calculator.channel);
    expect(manual.channel).not.toBe(migrated.calculator!.channel);
    expect(manual.noiseFigureDb).toBe(9);
    expect(activeLinkDetails(migrated, flat)).toEqual(activeLinkDetails(raw, flat));
    expect(validateImport(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
  });

  it('copies the resolved pair, folding every derived loss once and freezing its provenance', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    const sector = newSectorModel([], 'Sector');
    state.map.antennaModels = [sector];
    tx.antenna.modelId = sector.id;
    tx.antenna.azimuthDeg = bearingDeg(rx, tx);
    tx.frequencyGhz = 2.4;
    rx.frequencyGhz = 2.5;
    rx.polarization = 'H';
    rx.noiseFigureDb = 9;
    rx.bandwidthMhz = 12;
    rx.protectionMarginDb = 4;
    rx.objective = 'avoidance';
    state.map.selectedId = rx.id;
    state.calculator!.standalone!.channel!.enabled = true;
    const groundAt = ({ lon }: { lon: number }) => Math.abs(lon - (tx.lon + rx.lon) / 2) < 0.0005 ? 40 : 0;
    const link = activeLinkDetails(state, groundAt);
    const path = evaluatePairs(state.map, state.inputs, groundAt)[0];
    const objective = linkedObjective(state.map, rx, path);
    const next = pullSnapshot(state, link, objective, pulledAt, groundAt);
    const snapshot = standaloneCalculator(next);

    for (const loss of [link.pattern.totalDb, link.propagationLossDb, link.rejectionDb, link.polarizationDb]) {
      expect(loss).toBeGreaterThan(0);
    }
    expect(snapshot.inputs).toEqual({
      ...state.inputs, txId: tx.name, rxId: rx.name, transmitPowerDbm: tx.powerDbm,
      txGainDbi: sector.gainDbi, rxGainDbi: rx.gainDbi, txLossDb: tx.cableLossDb, rxLossDb: rx.cableLossDb,
      frequencyGhz: 2.4, distanceM: separationM(tx, rx, groundAt, true), sensitivityDbm: rx.sensitivityDbm,
      interferenceThresholdDbm: rx.interferenceThresholdDbm, fadeMarginTargetDb: rx.fadeMarginTargetDb,
      otherLossDb: expect.closeTo(state.inputs.otherLossDb + link.pattern.totalDb + link.propagationLossDb + link.rejectionDb + link.polarizationDb),
    });
    expect(snapshot).toMatchObject({
      objective: 'avoidance', noiseFigureDb: 9, bandwidthMhz: 12, protectionMarginDb: 4, channel: { enabled: false },
      source: { pairName: `${tx.name} → ${rx.name}`, pulledAt, derivedLossDb: link.derivedOtherLossDb, txId: tx.id, rxId: rx.id, frequencyGhz: 2.4 },
    });
    // An unedited round trip keeps the 2.4/2.5 GHz endpoint separation.
    const roundTrip = buildPushChanges(next, link.pair!, false, groundAt);
    expect(roundTrip.changes.map(change => change.label)).not.toContain('Rx frequency override');
    expect(roundTrip.changes.map(change => change.label)).not.toContain('Tx frequency override');
    // An intentional frequency edit still applies to both endpoints.
    const edited = buildPushChanges(editStandaloneInput(next, 'frequencyGhz', 2.45), link.pair!, false, groundAt);
    expect(edited.changes.filter(change => change.label.endsWith('frequency override')).map(({ before, after }) => [before, after]))
      .toEqual([[2.4, 2.45], [2.5, 2.45]]);
    expect(calculateLink(manualLinkDetails(snapshot.inputs, snapshot.channel).inputs)).toEqual(calculateLink(link.inputs));
    expect(validateImport(JSON.parse(JSON.stringify(next)))).toEqual(next);
    expect(next.map).toBe(state.map);
    tx.powerDbm += 10;
    expect(snapshot.inputs.transmitPowerDbm).toBe(tx.powerDbm - 10);
  });

  it('refuses to pull while building data for the path has failed', () => {
    const state = freshDefaultState();
    Object.assign(state.map, { propagationModel: 'terrain', buildings: true });
    let failed = true;
    const groundAt = withBuildings(flat, Object.assign(() => 0, { isPathFailed: () => failed, isPathKnown: () => !failed }));
    const link = activeLinkDetails(state, groundAt);
    expect(link.elevationKnown).toBe(true);
    expect(pullSnapshot(state, link, 'desired', pulledAt, groundAt)).toBe(state);
    failed = false;
    expect(standaloneCalculator(pullSnapshot(state, activeLinkDetails(state, groundAt), 'desired', pulledAt, groundAt)).source?.pulledAt).toBe(pulledAt);
  });

  it('keeps standalone edits out of the shared inputs and workspace sensors', () => {
    const state = freshDefaultState();
    const updated = updateStandalone(editStandaloneInput(state, 'frequencyGhz', 2.4), settings => ({
      ...settings, objective: 'avoidance', noiseFigureDb: 9, channel: { ...settings.channel!, enabled: true },
    }));
    expect(standaloneCalculator(updated)).toMatchObject({
      inputs: { frequencyGhz: 2.4 }, objective: 'avoidance', noiseFigureDb: 9, channel: { enabled: true },
    });
    expect(updated.inputs).toBe(state.inputs);
    expect(updated.map).toBe(state.map);
    expect(updated.linkObjective).toBe('desired');
    expect(updated.calculator?.channel).toEqual(state.calculator?.channel);
    expect(activeLinkDetails(updated, flat)).toEqual(activeLinkDetails(state, flat));
  });
});

describe('push to workspace', () => {
  const setup = () => {
    const defaults = freshDefaultState();
    defaults.map.useTerrainElevation = false;
    return updateStandalone(defaults, settings => ({
      ...settings,
      source: { pairName: 'Example link', pulledAt, derivedLossDb: 96 },
      inputs: { ...settings.inputs, transmitPowerDbm: 19, txGainDbi: 8, rxGainDbi: 6, txLossDb: 2, rxLossDb: 3,
        sensitivityDbm: -95, interferenceThresholdDbm: -80, fadeMarginTargetDb: 4, frequencyGhz: 5.8,
        distanceM: 750, otherLossDb: 100, polarizationLossDb: 17, obstructionLossDb: 29 },
    }));
  };

  it('lists only changed sensor fields and leaves sensors on a matching shared frequency without modifying shared inputs', () => {
    const state = setup();
    const pair = activeLinkDetails(state, flat).pair!;
    const plan = buildPushChanges(state, pair, false, flat);
    expect(plan.error).toBeUndefined();
    expect(plan.notes).toEqual([]);
    expect(plan.changes.map(({ label, before, after }) => [label, before, after])).toEqual([
      ['Tx power', 30, 19], ['Tx gain', 12, 8], ['Tx cable loss', 1.5, 2],
      ['Rx gain', 15, 6], ['Rx cable loss', 1, 3],
      ['Rx sensitivity', -85, -95], ['Rx interference threshold', -65, -80], ['Rx fade margin target', 15, 4],
    ]);
    const next = applyPushChanges(state, plan);
    expect(next.inputs).toBe(state.inputs);
    expect(next.calculator).toBe(state.calculator);
    expect(next.map.sensors[0]).toEqual({ ...pair.tx, powerDbm: 19, gainDbi: 8, cableLossDb: 2, frequencyGhz: 'default' });
    expect(next.map.sensors[1]).toEqual({ ...pair.rx, gainDbi: 6, cableLossDb: 3, frequencyGhz: 'default',
      sensitivityDbm: -95, interferenceThresholdDbm: -80, fadeMarginTargetDb: 4 });
    expect(buildPushChanges(next, activeLinkDetails(next, flat).pair!, false, flat).changes).toEqual([]);
  });

  it('writes frequency overrides to both sensors when the standalone frequency differs from shared', () => {
    const state = editStandaloneInput(setup(), 'frequencyGhz', 6);
    const plan = buildPushChanges(state, activeLinkDetails(state, flat).pair!, false, flat);
    expect(plan.changes.filter(change => change.label.endsWith('frequency override')).map(({ label, before, after }) => [label, before, after])).toEqual([
      ['Tx frequency override', 'Shared (5.8 GHz)', 6], ['Rx frequency override', 'Shared (5.8 GHz)', 6],
    ]);
    const next = applyPushChanges(state, plan);
    expect(next.map.sensors.slice(0, 2).map(sensor => sensor.frequencyGhz)).toEqual([6, 6]);
    expect(buildPushChanges(next, activeLinkDetails(next, flat).pair!, false, flat).changes).toEqual([]);
  });

  it('skips directional gains and moves only Rx along the existing bearing when requested', () => {
    const state = setup();
    const model = newSectorModel([], 'Directional');
    state.map.antennaModels = [model];
    state.map.sensors[0].antenna.modelId = model.id;
    const pair = activeLinkDetails(state, flat).pair!;
    const plan = buildPushChanges(state, pair, true, flat);
    expect(plan.notes).toEqual(['Tx gain is set by Directional and will be skipped.']);
    expect(plan.changes.map(change => change.label)).not.toContain('Tx gain');
    expect(plan.tx).toMatchObject({ gainDbi: pair.tx.gainDbi, powerDbm: 19, lat: pair.tx.lat, lon: pair.tx.lon });
    expect(plan.rx.gainDbi).toBe(6);
    expect(plan.changes.at(-1)).toMatchObject({ label: '3D separation (move Rx)', after: 750 });
    expect(separationM(plan.tx, plan.rx, flat, false)).toBeCloseTo(750, 5);
    expect(bearingDeg(plan.tx, plan.rx)).toBeCloseTo(bearingDeg(pair.tx, pair.rx), 3);
  });

  it('sets gain on a sensor using a library omni without changing the shared model', () => {
    const state = setup();
    const model = { ...newSectorModel([], 'Imported omni'), kind: 'omni' as const };
    state.map.antennaModels = [model];
    for (const sensor of state.map.sensors) sensor.antenna.modelId = model.id;
    const pair = activeLinkDetails(state, flat).pair!;
    const plan = buildPushChanges(state, pair, false, flat);
    expect(plan.changes).toContainEqual({ label: 'Tx gain', before: model.gainDbi, after: 8, unit: 'dBi' });
    expect(plan.changes).toContainEqual({ label: 'Tx antenna', before: model.name, after: 'Built-in Omni', unit: '' });
    const updated = applyPushChanges(state, plan);
    expect(updated.map.antennaModels).toBe(state.map.antennaModels);
    expect(updated.map.sensors.map(sensor => sensor.antenna.modelId)).toEqual([OMNI_MODEL_ID, OMNI_MODEL_ID]);
    expect(activeLinkDetails(updated, flat).inputs).toMatchObject({ txGainDbi: 8, rxGainDbi: 6 });
  });

  it('waits for terrain along the bearing before reporting a separation as unreachable', () => {
    const state = editStandaloneInput(setup(), 'distanceM', 600);
    state.map.useTerrainElevation = true;
    state.map.sensors[0].aglM = 1000;
    const [tx, rx] = state.map.sensors;
    // Tx stands on 0 m ground and the far side of the bearing on 900 m. Before that loads, the solver reads 0 m,
    // which makes 600 m look unreachable from a 1 km mast.
    let loaded = false;
    const atTx = (p: { lat: number; lon: number }) => p.lat === tx.lat && p.lon === tx.lon;
    const atRx = (p: { lat: number; lon: number }) => p.lat === rx.lat && p.lon === rx.lon;
    const groundAt = Object.assign(
      (p: { lat: number; lon: number }) => atTx(p) ? 0 : loaded || atRx(p) ? 900 : null,
      { isPending: (p: { lat: number; lon: number }) => !loaded && !atTx(p) && !atRx(p) },
    );
    const pair = { tx, rx };
    const waiting = buildPushChanges(state, pair, true, groundAt);
    expect(waiting.error).toBe('Waiting for path data along this bearing.');
    expect(waiting.searchPath?.tx).toBe(waiting.tx);
    expect(applyPushChanges(state, waiting)).toBe(state);
    loaded = true;
    const ready = buildPushChanges(state, pair, true, groundAt);
    expect(ready.error).toBeUndefined();
    expect(ready.changes.map(change => change.label)).toContain('3D separation (move Rx)');
  });

  it('bounds the bearing data request to the solver search for a huge separation', () => {
    const state = editStandaloneInput(setup(), 'distanceM', 1e12);
    state.map.useTerrainElevation = true;
    const [tx, rx] = state.map.sensors;
    const known = (p: { lat: number; lon: number }) => (p.lat === tx.lat && p.lon === tx.lon) || (p.lat === rx.lat && p.lon === rx.lon);
    const groundAt = Object.assign((p: { lat: number; lon: number }) => known(p) ? 0 : null, { isPending: (p: { lat: number; lon: number }) => !known(p) });
    const plan = buildPushChanges(state, { tx, rx }, true, groundAt);
    const end = toLocalM(plan.searchPath!.rx);
    expect(Math.max(Math.abs(end.xM), Math.abs(end.yM))).toBeLessThanOrEqual(WORLD_LIMIT_M + 1e-3);
    expect(applyPushChanges(state, plan)).toBe(state);
    for (const distanceM of [Infinity, Number.NaN, -5]) {
      const invalid = buildPushChanges(editStandaloneInput(state, 'distanceM', distanceM), { tx, rx }, true, groundAt);
      expect(invalid.searchPath).toBeUndefined();
      expect(invalid.error).toBeDefined();
    }
  });

  it('searches west like the solver when Tx and Rx share a position', () => {
    const state = editStandaloneInput(setup(), 'distanceM', 600);
    state.map.useTerrainElevation = true;
    state.map.sensors[1] = { ...state.map.sensors[1], lat: state.map.sensors[0].lat, lon: state.map.sensors[0].lon };
    state.map.sensors[0].aglM = 1000;
    const [tx, rx] = state.map.sensors;
    let loaded = false;
    const atSite = (p: { lat: number; lon: number }) => p.lat === tx.lat && p.lon === tx.lon;
    const groundAt = Object.assign(
      (p: { lat: number; lon: number }) => atSite(p) ? 0 : loaded ? 900 : null,
      { isPending: (p: { lat: number; lon: number }) => !loaded && !atSite(p) },
    );
    const waiting = buildPushChanges(state, { tx, rx }, true, groundAt);
    expect(waiting.error).toBe('Waiting for path data along this bearing.');
    const [from, to] = [toLocalM(tx), toLocalM(waiting.searchPath!.rx)];
    expect(from.xM - to.xM).toBeCloseTo(600, 3);
    expect(to.yM).toBeCloseTo(from.yM, 3);
    loaded = true;
    const ready = buildPushChanges(state, { tx, rx }, true, groundAt);
    expect(ready.error).toBeUndefined();
    expect(ready.changes.map(change => change.label)).toContain('3D separation (move Rx)');
  });

  it('keeps the whole push unapplied when the selected separation cannot be reached', () => {
    const state = editStandaloneInput(setup(), 'distanceM', 10);
    state.map.sensors[0].aglM = 100;
    const pair = activeLinkDetails(state, flat).pair!;
    const plan = buildPushChanges(state, pair, true, flat);
    expect(plan.error).toContain('at least');
    expect(applyPushChanges(state, plan)).toBe(state);
  });
});
