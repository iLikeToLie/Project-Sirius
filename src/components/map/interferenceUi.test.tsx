import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { freshDefaultState } from '../../data/defaults';
import { assessAll, transmitterPowerRange } from '../../lib/interference';
import { formatNumber } from '../../lib/rf';
import { evaluatePairs } from '../../lib/sensors';
import { statusTone } from '../ui';
import { RxMeterStack } from './RxMeterStack';
import { SensorListCard } from './SensorListCard';
import { SelectedSensorCard } from './SelectedSensorCard';
import { LinkSettingsCard } from './LinkSettingsCard';
import { LinkBudgetDrawer } from './LinkBudgetDrawer';

const noop = () => undefined;
const state = freshDefaultState();
state.map.useTerrainElevation = false;
state.map.propagationModel = 'free-space';
state.map.defaultObjective = 'avoidance';
const pairs = evaluatePairs(state.map, state.inputs, () => 0);
const assessments = assessAll(state.map, pairs);
const rx = state.map.sensors[1];
const assessment = assessments.get(rx.id)!;

describe('interference workspace display', () => {
  it('shows the enabled scenario limit and explains an EIRP-bound infeasible power range', () => {
    const scenario = freshDefaultState();
    const [tx, receiver] = scenario.map.sensors;
    scenario.map.useTerrainElevation = false;
    receiver.objective = 'desired';
    receiver.desiredTxIds = [tx.id];
    const results = evaluatePairs(scenario.map, scenario.inputs, () => 0);
    const settings = { ...scenario.calculator!, eirpLimitEnabled: true, eirpLimitDbm: -100 };
    const card = renderToStaticMarkup(<LinkSettingsCard inputs={scenario.inputs} map={scenario.map} setMap={noop} onChange={noop} settings={settings} updateSettings={noop} />);
    expect(card).toContain('EIRP limit (all transmitters, boresight)');
    expect(card).toContain('value="-100"');
    const render = (eirpLimitDbm?: number) => renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={scenario.inputs.frequencyGhz} sensor={tx} map={scenario.map} pairs={results} assessments={assessAll(scenario.map, results)} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} eirpLimitDbm={eirpLimitDbm} />);
    const limited = render(settings.eirpLimitDbm);
    expect(limited).toContain('Limited by EIRP limit (-100.00 dBm)');
    expect(limited).toMatch(/No feasible power:[^<]+EIRP limit/);
    expect(limited).not.toContain('Set to max');
    expect(render()).not.toContain('EIRP limit');
  });

  it('offers all four polarization choices for transmitters and receivers', () => {
    for (const sensor of state.map.sensors) {
      const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={sensor} map={state.map} pairs={pairs} assessments={assessments} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
      expect(html).toContain('aria-label="Sensor polarization"');
      for (const value of ['V', 'H', 'RHCP', 'LHCP']) expect(html).toContain(`value="${value}"`);
    }
  });

  it('explains additive shared polarization loss and cautious urban XPD settings', () => {
    const html = renderToStaticMarkup(<LinkSettingsCard inputs={state.inputs} map={state.map} setMap={noop} onChange={noop} settings={state.calculator!} updateSettings={noop} />);
    for (const text of ['Cross-polar discrimination (XPD)', '15 dB', 'cluttered urban', 'per-sensor mismatch is added on top']) expect(html).toContain(text);
  });

  it('shows the live shared manual losses in the drawer and hides a zero total', () => {
    const custom = freshDefaultState();
    custom.map.useTerrainElevation = false;
    const render = () => {
      const paths = evaluatePairs(custom.map, custom.inputs, () => 0);
      return renderToStaticMarkup(<LinkBudgetDrawer state={custom} pairs={paths} assessments={assessAll(custom.map, paths)} groundAt={() => 0} open onToggle={noop} onEdit={noop} pin={null} onPin={noop} size={null} onResize={noop} />);
    };
    expect(render()).toContain('Shared manual losses: 4.0 dB');
    custom.inputs.otherLossDb = 1.5;
    expect(render()).toContain('Shared manual losses: 5.0 dB');
    Object.assign(custom.inputs, { polarizationLossDb: 0, obstructionLossDb: 0, otherLossDb: 0 });
    expect(render()).not.toContain('Shared manual losses');
  });

  it('reports the per-sensor mismatch separately while keeping shared loss editable in the drawer', () => {
    const custom = freshDefaultState();
    custom.map.useTerrainElevation = false;
    custom.map.propagationModel = 'free-space';
    custom.map.sensors[1].polarization = 'H';
    const results = evaluatePairs(custom.map, custom.inputs, () => 0);
    const html = renderToStaticMarkup(<LinkBudgetDrawer state={custom} pairs={results} assessments={assessAll(custom.map, results)} groundAt={() => 0} open onToggle={noop} onEdit={noop} pin={null} onPin={noop} size={null} onResize={noop} />);
    expect(html).toContain('Per-sensor polarization mismatch');
    expect(html).toContain('15.00');
    expect(html).toContain('per-sensor mismatch is added on top');
    expect(html).toMatch(/<span>Polarization mismatch<\/span>.*?value="0.5"/);
  });

  it('offers a collapsed noise-floor derivation only for receivers', () => {
    const render = (sensor: typeof rx) => renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={sensor} map={state.map} pairs={pairs} assessments={assessments} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    const html = render(rx);
    for (const text of ['Derive from noise floor', 'Noise figure', 'I/N', '-95.0', '-101.0', 'Use as interference threshold']) expect(html).toContain(text);
    expect(html).not.toMatch(/<details[^>]*\bopen/);
    expect(render(state.map.sensors[0])).not.toContain('Derive from noise floor');
  });
  it('uses warning and danger for the new statuses', () => {
    expect(statusTone('Marginal interference')).toBe('warning');
    expect(statusTone('Interfered link')).toBe('danger');
  });

  it('shows the aggregate total and protected-limit marker in avoidance meters', () => {
    const html = renderToStaticMarkup(<RxMeterStack links={pairs} inputs={state.inputs} objective="avoidance" assessment={assessment} />);
    expect(html).toContain('Total interference');
    expect(html).toContain('Protected limit');
    expect(html).toContain('protected-marker');
  });

  it('draws the Rx power meter on a -95..-55 dBm scale with sensitivity and interference references', () => {
    const inputs = { ...state.inputs, sensitivityDbm: -85, interferenceThresholdDbm: -65, fadeMarginTargetDb: 10 };
    const link = { ...pairs[0], elevationKnown: true, result: { ...pairs[0].result, receivedPowerDbm: -74.24 } };
    const html = renderToStaticMarkup(<RxMeterStack links={[link]} inputs={inputs} objective="avoidance" assessment={{ ...assessment, aggregate: false, limitDbm: -68 }} />);
    expect(html).toContain('-74.24 dBm');
    expect(html).toContain('<span>-95 dBm</span><span>-55 dBm</span>');
    expect(html).toContain('Sensitivity <b>-85.00 dBm</b>');
    expect(html).toContain('Interference <b>-65.00 dBm</b>');
    expect(html).toContain('protected-marker');
    const desired = renderToStaticMarkup(<RxMeterStack links={[link]} inputs={inputs} objective="desired" assessment={assessment} />);
    expect(desired).toContain('Required level <b>-75.00 dBm</b>');
    expect(desired).toContain('required-marker');
    expect(desired).not.toContain('protected-marker');
    expect(desired).toContain('threshold-marker');
    expect(desired).toContain('Interference <b>-65.00 dBm</b>');
  });

  it('widens the Rx meter only when a level falls outside the default scale', () => {
    const link = { ...pairs[0], elevationKnown: true, result: { ...pairs[0].result, receivedPowerDbm: -110 } };
    const html = renderToStaticMarkup(<RxMeterStack links={[link]} inputs={{ ...state.inputs, sensitivityDbm: -85, interferenceThresholdDbm: -65, fadeMarginTargetDb: 10 }} objective="desired" assessment={assessment} />);
    expect(html).toContain('<span>-115 dBm</span><span>-55 dBm</span>');
  });

  it('shows the drawer toggle as a chevron button with aria-expanded and an Rx power meter section', () => {
    const custom = freshDefaultState();
    custom.map.useTerrainElevation = false;
    const results = evaluatePairs(custom.map, custom.inputs, () => 0);
    const html = renderToStaticMarkup(<LinkBudgetDrawer state={custom} pairs={results} assessments={assessAll(custom.map, results)} groundAt={() => 0} open onToggle={noop} onEdit={noop} pin={null} onPin={noop} size={null} onResize={noop} />);
    expect(html).toMatch(/<button[^>]*class="ghost drawer-toggle"[^>]*aria-expanded="true"/);
    expect(html).toContain('drawer-chevron');
    expect(html).not.toMatch(/Link budget [+−]/);
    expect(html).toContain('Rx power meter');
  });

  it('shows receiver aggregate status in the sensor list', () => {
    const html = renderToStaticMarkup(<SensorListCard sensors={state.map.sensors} pairs={pairs} assessments={assessments} selectedId={null} onSelect={noop} onAdd={noop} onRemove={noop} />);
    expect(html).toContain('1 interferer (aggregate)');
  });

  it('shows receiver assessment readouts, contributors, and editable settings', () => {
    const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={rx} map={state.map} pairs={pairs} assessments={assessments} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    for (const text of ['aggregate of 1', 'Protected limit', 'Required C/I', 'Protection margin', 'Use scenario (3 dB)', '100%']) expect(html).toContain(text);
  });

  it('exposes scenario interference settings', () => {
    const html = renderToStaticMarkup(<LinkSettingsCard inputs={state.inputs} map={state.map} setMap={noop} onChange={noop} settings={state.calculator!} updateSettings={noop} />);
    for (const text of ['Protection margin', 'Avoidance receivers only', 'All receivers', 'Off']) expect(html).toContain(text);
  });

  it('shows the three highest-priority fixes below a receiver violation', () => {
    const results = pairs.map(p => ({ ...p, result: { ...p.result, receivedPowerDbm: -67 } }));
    const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={rx} map={state.map} pairs={results} assessments={assessAll(state.map, results)} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    expect(html).toContain('aria-label="Fix suggestions"');
    expect(html).toContain(`Reduce ${state.map.sensors[0].name} power by 1.00 dB`);
    expect(html).toMatch(/Reduce .*? power by .*?<\/li><li>Set .*? centre frequency .*?<\/li><li>Switch .*? polarization/);
    expect(html).not.toContain('separation from');
  });

  it('offers a C/I fix even when interference is below the threshold', () => {
    const desired = { ...rx, objective: 'desired' as const, desiredTxIds: [state.map.sensors[0].id], requiredCiDb: 15 };
    const extra = { ...state.map.sensors[0], id: 'extra', name: 'Extra transmitter' };
    const map = { ...state.map, sensors: [state.map.sensors[0], desired, extra] };
    const results = [
      { ...pairs[0], intended: true, result: { ...pairs[0].result, status: 'Acceptable link' as const, receivedPowerDbm: -60 } },
      { ...pairs[0], txId: extra.id, txName: extra.name, intended: false, result: { ...pairs[0].result, receivedPowerDbm: -70 } },
    ];
    const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={desired} map={map} pairs={results} assessments={assessAll(map, results)} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    expect(html).toContain('Reduce Extra transmitter power by 5.00 dB');
    expect(html).toContain('C/I requirement');
  });

  it('explains conflicting transmitter bounds and hides the infeasible maximum action', () => {
    const served = { ...rx, id: 'served', name: 'Served receiver', objective: 'desired' as const, sensitivityDbm: -50 };
    const map = { ...state.map, sensors: [...state.map.sensors, served] };
    const results = evaluatePairs(map, state.inputs, () => 0);
    const bounds = transmitterPowerRange(map, map.sensors[0].id, results);
    const min = formatNumber(bounds.minDbm!, 1);
    const max = formatNumber(bounds.maxDbm, 1);
    const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={map.sensors[0]} map={map} pairs={results} assessments={assessAll(map, results)} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    expect(html).toContain(`No feasible power: the lowest power that serves its receivers (${min} dBm) is above the highest that protects others (${max} dBm). Move or retune.`);
    expect(html).toContain('protected limit');
    expect(html).not.toContain('Power range:');
    expect(html).not.toContain('Set to max');
  });

  it.each([31, 30, 29])('warns about the limiting pair’s %i dB of combined pattern loss only above 30 dB', totalDb => {
    const [tx] = state.map.sensors;
    const other = { ...rx, id: 'other', name: 'Other receiver', interferenceThresholdDbm: rx.interferenceThresholdDbm + 20 };
    const map = { ...state.map, sensors: [...state.map.sensors, other] };
    const [pair] = pairs;
    const results = [
      { ...pair, rxId: other.id, pattern: { ...pair.pattern, txDb: 25, rxDb: 25, totalDb: 50 } },
      { ...pair, pattern: { ...pair.pattern, txDb: 16, rxDb: totalDb - 16, totalDb } },
    ];
    const html = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={tx} map={map} pairs={results} assessments={assessAll(map, results)} groundAt={() => 0} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
    expect(html).toContain(`Limited by ${rx.name}`);
    if (totalDb > 30) {
      expect(html).toContain('This ceiling relies on 31.00 dB of antenna pattern loss; re-pointing either antenna changes it.');
      expect(html).toContain('Tx 16.00 dB · Rx 15.00 dB');
    } else {
      expect(html).not.toContain('This ceiling relies on');
    }
  });
});
