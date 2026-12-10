import { useEffect, useRef, useState } from 'react';
import type { LinkObjective } from '../../types';
import { formatNumber } from '../../lib/rf';
import { SharedLossChip } from './LinkSettingsCard';
import { type LatLon, toLocalM } from '../../lib/geo';
import { PLACEMENT } from '../../lib/interference';
import type { ZoneResult } from '../../lib/zones';
import { signalColour } from '../../lib/signalColour';

export type CoverageStyle = 'gradient' | 'bands';
export type CoverageLayer = 'range' | 'interference' | 'placement';

const LAYER_TIPS = {
  range: 'Range: coverage of the selected transmitter or receiver',
  interference: 'Interference: total interference power at the reference receiver',
  placement: 'Placement: where the selected transmitter can safely be moved',
} as const;

const SHOW_ALL_TIP = [
  'Show all bands',
  '',
  'Normally the Range layer paints only the bands for the active objective:',
  '• Desired: Required (green) and Sensitivity (yellow).',
  '• Avoidance: Interference (red).',
  '',
  'Tick this to paint all three bands at once, whichever objective is selected. With the gradient style it also widens the signal scale to cover both objectives.',
  '',
  'Bands overlap: any area that is interfered is painted red, and red takes priority over green and yellow. Near the transmitter the signal is strongest, so that area shows red even though it is also within the Required and Sensitivity ranges.',
  '',
  'Untick to see only the active objective.',
].join('\n');

const PLACEMENT_LABELS: Record<number, string> = {
  [PLACEMENT.recommended]: 'Recommended',
  [PLACEMENT.safe]: 'Safe',
  [PLACEMENT.marginal]: 'Marginal',
  [PLACEMENT.unsafe]: 'Unsafe',
  [PLACEMENT.unknown]: 'Unknown',
};

function placementAt(result: ZoneResult | undefined, at: LatLon) {
  if (!result) return 'Placement data unavailable';
  const { bounds, rows, cols, classes } = result;
  const { xM, yM } = toLocalM(at);
  if (xM < bounds.minX || xM > bounds.maxX || yM < bounds.minY || yM > bounds.maxY) return 'Outside the placement area';
  const col = Math.round(cols * (xM - bounds.minX) / (bounds.maxX - bounds.minX));
  const row = Math.round(rows * (yM - bounds.minY) / (bounds.maxY - bounds.minY));
  return PLACEMENT_LABELS[classes[row * (cols + 1) + col]];
}

export function CoverageLegend({ objective, showAll, onShowAll, terrain, range, coverageStyle, onCoverageStyle, coverageLayer, onCoverageLayer, referenceName, aggregate, placementName, eirpOverageDb, sharedLossDb = 0, onOpenLinkSettings, victimNames = [], servedNames = [], placementResult, mapCentre }: { objective: LinkObjective; showAll: boolean; onShowAll: (show: boolean) => void; terrain: boolean; range?: { lo: number; hi: number }; coverageStyle: CoverageStyle; onCoverageStyle: (style: CoverageStyle) => void; coverageLayer: CoverageLayer; onCoverageLayer: (layer: CoverageLayer) => void; referenceName?: string; aggregate?: boolean; placementName?: string; eirpOverageDb?: number; sharedLossDb?: number; onOpenLinkSettings?: () => void; victimNames?: string[]; servedNames?: string[]; placementResult?: ZoneResult; mapCentre?: LatLon }) {
  const ref = useRef<HTMLElement | null>(null);
  const [checkedAt, setCheckedAt] = useState<LatLon>();
  // Publish the legend's height so the sensor list above it can shrink to stay clear of it.
  useEffect(() => {
    const el = ref.current; const host = el?.parentElement;
    if (!el || !host || typeof ResizeObserver === 'undefined') return;
    const publish = () => host.style.setProperty('--legend-h', `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => { observer.disconnect(); host.style.removeProperty('--legend-h'); };
  }, []);
  const total = coverageLayer === 'interference';
  const placement = coverageLayer === 'placement';
  const stops = range ? Array.from({ length: 12 }, (_, i) => { const [r, g, b] = signalColour(range.lo + (range.hi - range.lo) * (i / 11), range.lo, range.hi); return `rgb(${r} ${g} ${b})`; }).join(', ') : '';
  return <aside ref={ref} className="coverage-legend" aria-label="Coverage legend" title={placement ? 'Safe respects all protected victim allowances; Recommended also reaches every served receiver’s sensitivity plus fade margin. Receiver-side terrain diffraction uses a reciprocity approximation; grey hatching marks unknown paths.' : total || terrain ? 'Grey hatching marks unknown paths or ground with no elevation data.' : 'Dashed rings are free-space reference ranges; grey hatching marks ground with no elevation data.'}>
    <div className="segmented coverage-layers" role="group" aria-label="Coverage layer">
      {(['range', 'interference', 'placement'] as const).map(layer => <button key={layer} type="button" className={coverageLayer === layer ? 'active' : ''} aria-label={layer === 'range' ? 'Range' : layer === 'interference' ? 'Interference' : 'Placement'} aria-pressed={coverageLayer === layer} disabled={layer === 'placement' && !placementName} title={layer === 'placement' && !placementName ? 'Select a transmitter to show safe placement' : LAYER_TIPS[layer]} onClick={() => onCoverageLayer(layer)}>{layer === 'range' ? 'Range' : layer === 'interference' ? 'Interference' : 'Placement'}</button>)}
    </div>
    <div className="legend-head"><b>{placement ? placementName ? `Placement for ${placementName}` : 'Select a transmitter to show safe placement' : total ? referenceName ? `Total interference at ${referenceName}'s settings (${aggregate ? 'aggregate' : 'worst single'})` : 'Add a receiver to show total interference' : terrain ? 'Terrain coverage' : 'Free-space zones'}</b>{!total && !placement && <span>{objective === 'desired' ? 'Desired' : 'Avoidance'}</span>}</div>
    {total && <SharedLossChip lossDb={sharedLossDb} onOpen={onOpenLinkSettings} />}
    {placement && <>
      <span className="legend-swatches"><i aria-hidden="true" className="swatch swatch-acceptable" /> Recommended <i aria-hidden="true" className="swatch swatch-safe" /> Safe <i aria-hidden="true" className="swatch swatch-weak" /> Marginal <i aria-hidden="true" className="swatch swatch-interference" /> Unsafe <i aria-hidden="true" className="swatch" style={{ background: 'repeating-linear-gradient(45deg, #999 0 2px, transparent 2px 6px)' }} /> Unknown</span>
      {placementName && <>
        <span>Pan the map to a location. Use the arrow keys when the map has focus.</span>
        <button type="button" className="ghost" disabled={!mapCentre} onClick={() => setCheckedAt(mapCentre)}>Check placement at map centre</button>
        <span role="status">{checkedAt && `${placementAt(placementResult, checkedAt)} at ${checkedAt.lat.toFixed(5)}, ${checkedAt.lon.toFixed(5)}`}</span>
      </>}
      {placementName && eirpOverageDb !== undefined && eirpOverageDb > 0 &&
        <span>{placementName} is {formatNumber(eirpOverageDb)} dB over the EIRP limit; classes use its current power.</span>}
      <span>Victims: {victimNames.join(', ') || 'None'}</span>
      <span>Served: {servedNames.join(', ') || 'None'}</span>
      <span>Paths are treated as reciprocal; terrain diffraction from the receiver side is an approximation. Grey hatching marks unknown paths or ground.</span>
    </>}
    {!placement && (terrain || total) && (
      <div className="segmented coverage-style" role="group" aria-label="Coverage style">
        {(['gradient', 'bands'] as const).map((style) => (
          <button key={style} type="button" className={coverageStyle === style ? 'active' : ''} aria-pressed={coverageStyle === style} onClick={() => onCoverageStyle(style)}>
            {style === 'gradient' ? 'Gradient' : 'Bands'}
          </button>
        ))}
      </div>
    )}
    {!placement && (range
      ? <div className="signal-scale"><i style={{ background: `linear-gradient(to right, ${stops})` }} /><span><em>{Math.round(range.lo)} dBm</em><em>{Math.round(range.hi)} dBm</em></span></div>
      : total ? <span className="legend-swatches"><i className="swatch swatch-weak" /> Protected margin <i className="swatch swatch-interference" /> Interference</span> : <span className="legend-swatches"><i className="swatch swatch-acceptable" /> Required <i className="swatch swatch-weak" /> Sensitivity <i className="swatch swatch-interference" /> Interference</span>)}
    {!total && !placement && <label className="legend-check" title={SHOW_ALL_TIP}><input type="checkbox" checked={showAll} onChange={e => onShowAll(e.target.checked)} /> Show all bands</label>}
  </aside>;
}
