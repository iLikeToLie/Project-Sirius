import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import App, { CalculatorView } from './App';
import { freshDefaultState } from './data/defaults';
import { activeLinkDetails, applyInputEdit } from './lib/activeLink';
import { newSectorModel } from './lib/antenna';
import { withBuildings } from './lib/buildings';
import type { GroundAt } from './lib/elevation';
import { calculateLink, formatNumber } from './lib/rf';
import { assessAll } from './lib/interference';
import { SelectedSensorCard } from './components/map/SelectedSensorCard';
import { evaluatePairs } from './lib/sensors';
import type { AppState } from './types';

const { sweepView } = vi.hoisted(() => ({ sweepView: { current: 'calculator' } }));
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useState: (initial: unknown) => react.useState(initial === 'calculator' ? sweepView.current : initial),
  };
});

const flat: GroundAt = () => 0;
const noop = () => undefined;
const renderCalculator = (state: AppState, groundAt = flat) => {
  const link = activeLinkDetails(state, groundAt);
  return renderToStaticMarkup(<CalculatorView state={state} link={link} result={calculateLink(link.inputs, state.linkObjective)} setState={noop} setInput={noop} editInput={noop} />);
};

describe('Calculator fields', () => {
  it.each(['tx', 'rx'] as const)('locks the %s gain and shows the same model name as the write-through refusal', role => {
    const state = freshDefaultState();
    const model = newSectorModel([], 'Library Panel');
    state.map.antennaModels = [model];
    state.map.sensors.find(s => s.role === role)!.antenna.modelId = model.id;
    const edit = applyInputEdit(state, role === 'tx' ? 'txGainDbi' : 'rxGainDbi', 23, flat);
    expect(edit).toEqual({ ok: false, reason: 'Set by antenna model Library Panel. Edit the model to change its gain.' });
    const html = renderCalculator(state);
    const label = role === 'tx' ? 'Tx' : 'Rx';
    expect(html).toMatch(new RegExp(`${label} antenna gain</span><div[^>]*><input[^>]*readOnly`, 'i'));
    expect(html.match(/<input\b[^>]*\btype="number"[^>]*\breadOnly=""/gi)).toHaveLength(1);
    if (!edit.ok) expect(html).toContain(edit.reason);
  });

  it('shows manual Other loss separately and uses the combined loss in the budget after an edit', () => {
    const state = freshDefaultState();
    state.map.propagationModel = 'free-space';
    state.map.sensors.find(s => s.role === 'tx')!.polarization = 'V';
    state.map.sensors.find(s => s.role === 'rx')!.polarization = 'H';
    state.map.crossPolarDiscriminationDb = 15;
    const edit = applyInputEdit(state, 'otherLossDb', 7, flat);
    if (!edit.ok) throw new Error(edit.reason);
    const link = activeLinkDetails(edit.state, flat);
    expect(link.inputs.otherLossDb).toBe(22);
    const [pair] = evaluatePairs(edit.state.map, edit.state.inputs, flat);
    expect(calculateLink(link.inputs, state.linkObjective).receivedPowerDbm).toBe(pair.result.receivedPowerDbm);
    const html = renderCalculator(edit.state);
    expect(html).toMatch(/Other miscellaneous loss \(manual\)<\/span><div[^>]*><input[^>]*value="7"/);
    expect(html).toContain('+ 15.00 dB derived from the map link');
  });

  it('shows the elevation callout with a missing interior profile', () => {
    const state = freshDefaultState();
    state.map.useTerrainElevation = true;
    state.map.propagationModel = 'terrain';
    const gap: GroundAt = p => state.map.sensors.some(s => p.lat === s.lat && p.lon === s.lon) ? 0 : null;
    const html = renderCalculator(state, gap);
    expect(html).toContain('Invalid input');
    expect(html).toContain('Elevation unavailable');
  });
});

describe('Calculator link details', () => {
  it('renders linked protection, a named breakdown and advanced readouts', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    tx.name = 'Named transmitter';
    rx.name = 'Named receiver';
    rx.interferenceThresholdDbm = -72;
    rx.protectionMarginDb = 4;
    rx.bandwidthMhz = 12;
    rx.noiseFigureDb = 5;
    const html = renderCalculator(state);
    expect(html).toContain('meter-marker protected-marker');
    expect(html).toContain('Protected limit -76.00 dBm');
    expect(html).toContain('<b>Named transmitter → Named receiver</b>');
    expect(html).toContain('Diffraction (propagation)');
    expect(html).toMatch(/class="field field-readonly"><span>Receiver bandwidth<\/span><div class="input-with-unit"><input type="text" readOnly="" value="12\.00"\/><b>MHz<\/b>/);
    expect(html).toMatch(/Rx noise figure<\/span><div[^>]*><input[^>]*value="5"/);
    expect(html).toContain('Boresight EIRP');
    expect(html).toContain('Copy link budget');
  });

  it('reads each linked centre using the shared scenario default and hides manual controls', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    tx.frequencyGhz = 2.45;
    rx.frequencyGhz = 'default';
    state.map.rejectionModel = 'mask';
    state.map.crossPolarDiscriminationDb = 19;
    state.calculator!.channel!.enabled = true;
    const html = renderCalculator(state);
    expect(html).toContain('Set in the Link workspace');
    expect(html).toMatch(/class="field field-readonly"><span>Tx centre<\/span><div class="input-with-unit"><input type="text" readOnly="" value="2450"\/><b>MHz<\/b>/);
    expect(html).toMatch(/class="field field-readonly"><span>Rx centre<\/span><div class="input-with-unit"><input type="text" readOnly="" value="5800"\/><b>MHz<\/b>/);
    expect(html).toMatch(/class="field field-readonly"><span>Rejection model<\/span><div class="input-with-unit"><input type="text" readOnly="" value="Stepped mask"\/><b><\/b>/);
    expect(html).toMatch(/class="field field-readonly"><span>XPD<\/span><div class="input-with-unit"><input type="text" readOnly="" value="19"\/><b>dB<\/b>/);
    expect(html).not.toContain('Apply channel and polarization losses');
  });

  it('renders linked mask steps as text with both units', () => {
    const state = freshDefaultState();
    state.map.rejectionModel = 'mask';
    const html = renderCalculator(state);
    for (const [index, value] of ['20 MHz → 30 dB', '40 MHz → 45 dB', '60 MHz → 60 dB'].entries()) {
      expect(html).toMatch(new RegExp(`Mask step ${index + 1}</span><[^>]+>${value}<`));
    }
  });

  it('opens manual channel settings with operating-frequency defaults and the selected mask editor', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const disabled = renderCalculator(state);
    expect(disabled).toContain('<h3>Channel and polarization</h3>');
    expect(disabled).not.toContain('Tx centre</span>');
    Object.assign(state.calculator!.channel!, { enabled: true, rejectionModel: 'mask' });
    const enabled = renderCalculator(state);
    expect(enabled).toMatch(/Tx centre<\/span><div[^>]*><input[^>]*disabled[^>]*value="5800"/);
    expect(enabled).toContain('Tx polarization</span>');
    expect(enabled).toContain('Add mask step');
  });

  it('offers editable manual defaults and hides map-derived loss rows', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const html = renderCalculator(state);
    expect(html).toContain('Protection margin</span>');
    expect(html).toContain('Rx bandwidth</span>');
    expect(html).toContain('Rx noise figure</span>');
    expect(html).toContain('Apply threshold');
    expect(html).toContain('Check EIRP limit');
    expect(html).not.toContain('Diffraction (propagation)');
  });
});

it('uses the enabled manual Rx channel bandwidth in the noise estimate', () => {
  const state = freshDefaultState();
  state.map.sensors = [];
  Object.assign(state.calculator!.channel!, { enabled: true, rxBandwidthMhz: 1 });
  const html = renderCalculator(state);
  expect(html).toContain('Thermal-noise estimate</dt><dd>-108.00 dBm');
  expect(html).toContain('from Channel and polarization');
});

it('uses the persisted receiver NF in both threshold previews', () => {
  const state = freshDefaultState();
  const rx = state.map.sensors.find(sensor => sensor.role === 'rx')!;
  rx.noiseFigureDb = 12;
  rx.bandwidthMhz = 20;
  const pairs = evaluatePairs(state.map, state.inputs, flat);
  const workspace = renderToStaticMarkup(<SelectedSensorCard defaultFrequencyGhz={state.inputs.frequencyGhz} sensor={rx} map={state.map} pairs={pairs} assessments={assessAll(state.map, pairs)} groundAt={flat} zoneInfo={null} onChange={noop} onRoleChange={noop} onZonesFor={noop} />);
  expect(renderCalculator(state)).toContain('Threshold preview</dt><dd>-94.99 dBm');
  expect(workspace).toContain('Derived threshold (N + I/N)</dt><dd>-95.0 dBm');
});

it.each(['distance', 'gain'])('keeps manual channel rejection and XPD in the %s sweep', view => {
  const state = freshDefaultState();
  state.map.sensors = [];
  Object.assign(state.calculator!.channel!, {
    enabled: true, txCentreMhz: 5800, rxCentreMhz: 5900, acrDb: 30, rxPolarization: 'H',
  });
  state.distanceSweep.minDistanceM = state.inputs.distanceM;
  state.gainSweep.minGainDbi = state.inputs.txGainDbi;
  state.gainSweep.distancesM[0] = state.inputs.distanceM;
  state.gainSweep.gainToSweep = 'tx';
  const expected = calculateLink(activeLinkDetails(state, flat).inputs).receivedPowerDbm;
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(state) });
  sweepView.current = view;
  try {
    expect(renderToStaticMarkup(<App />)).toContain(`<td>${formatNumber(expected)}</td>`);
  } finally {
    sweepView.current = 'calculator';
    vi.unstubAllGlobals();
  }
});

it('marks received power as provisional while the active building path is pending', () => {
  const state = freshDefaultState();
  Object.assign(state.map, { propagationModel: 'terrain', buildings: true, useTerrainElevation: false });
  let ready = false;
  const groundAt = withBuildings(flat, Object.assign(() => 0, { isPathKnown: () => ready }));
  const profileSource = { groundAt, useTerrainElevation: false, ensureBox: noop };
  const render = () => {
    const link = activeLinkDetails(state, groundAt);
    return renderToStaticMarkup(<CalculatorView state={state} link={link} result={calculateLink(link.inputs)}
      profileSource={profileSource} setState={noop} setInput={noop} editInput={noop} />);
  };
  expect(render()).toContain('Path data loading - results may change');
  ready = true;
  expect(render()).not.toContain('Path data loading - results may change');
});

describe('Calculator Analysis', () => {
  it('renders all five tab panels with only Budget visible by default', () => {
    const html = renderCalculator(freshDefaultState());
    const panels = html.match(/<div role="tabpanel"[^>]*>/g) ?? [];
    expect(panels).toHaveLength(5);
    for (const id of ['budget', 'solve', 'clearance', 'sensitivity', 'power']) {
      const panel = panels.find(tag => tag.includes(`id="calculator-analysis-panel-${id}"`));
      expect(panel).toBeDefined();
      expect(panel?.includes('hidden=""')).toBe(id !== 'budget');
    }
  });

  it('explains the partial budget when terrain data is missing', () => {
    const state = freshDefaultState();
    state.map.useTerrainElevation = true;
    state.map.propagationModel = 'terrain';
    const html = renderCalculator(state, () => null);
    expect(html).toContain('id="calculator-analysis-heading">Link budget</h2>');
    expect(html).toContain('The waterfall requires a complete link budget.');
    expect(html).toContain('aria-label="Partial link budget steps"');
    expect(html).not.toContain('class="bar-target"');
  });

  it('keeps zero-change budget rows in the markup with the hidden attribute', () => {
    const html = renderCalculator(freshDefaultState());
    const table = html.match(/<table class="budget-table"[^>]*>[\s\S]*?<\/table>/)?.[0] ?? '';
    const zeroRows = (table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) ?? [])
      .filter(row => /<td>0\.00<\/td><td>[^<]+<\/td><\/tr>$/.test(row));
    expect(zeroRows.length).toBeGreaterThan(0);
    for (const row of zeroRows) expect(row).toMatch(/^<tr\b[^>]* hidden=""/);
  });
});
