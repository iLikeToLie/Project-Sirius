import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CalculatorView } from './App';
import { freshDefaultState } from './data/defaults';
import { activeLinkDetails, applyInputEdit } from './lib/activeLink';
import { newSectorModel } from './lib/antenna';
import type { GroundAt } from './lib/elevation';
import { calculateLink } from './lib/rf';
import { evaluatePairs } from './lib/sensors';
import type { AppState } from './types';

const flat: GroundAt = () => 0;
const noop = () => undefined;
const renderCalculator = (state: AppState, groundAt = flat) => {
  const link = activeLinkDetails(state, groundAt);
  return renderToStaticMarkup(<CalculatorView state={{ ...state, inputs: link.inputs }} link={link} result={calculateLink(link.inputs, state.linkObjective)} setState={noop} setInput={noop} editInput={noop} />);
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
    expect(html.match(/readonly/gi)).toHaveLength(1);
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
