import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { DEFAULT_CALCULATOR } from '../../data/defaults';
import type { AppState, LinkObjective } from '../../types';
import { activeLinkDetails, applyInputEdit, type LinkState } from '../../lib/activeLink';
import { flatGround } from '../../lib/buildings';
import { bearingScanLimitM, budgetSteps, calculatorTargetDbm, fresnelClearance, inputSensitivity, limitingClearance, pathDataIssue, solveCalculatorTarget, verifyBearingDistance, type calculatorDetails, type ClearanceResult } from '../../lib/calculatorExtras';
import { ELEVATION_ZOOM, type GroundAt } from '../../lib/elevation';
import { toLatLon, toLocalM, type LatLon } from '../../lib/geo';
import { calculateLink, formatNumber, type LinkResult } from '../../lib/rf';
import { CommitField, ReadoutTile } from '../ui';

const PathProfileChart = lazy(() => import('../map/PathProfileChart').then(module => ({ default: module.PathProfileChart })));

type NumericInput = 'distanceM' | 'transmitPowerDbm' | 'txGainDbi' | 'rxGainDbi';

type Props = {
  link: ReturnType<typeof activeLinkDetails>;
  result: LinkResult;
  details: ReturnType<typeof calculatorDetails>;
  objective: LinkObjective;
  editInput: (key: NumericInput, value: number) => string | undefined;
};

export type ProfileSource = {
  groundAt: GroundAt;
  useTerrainElevation: boolean;
  ensureBuildings?: (segments: [LatLon, LatLon][], retryFailed?: boolean) => void;
  ensureBox: (southWest: LatLon, northEast: LatLon, zoom: number, retryFailed?: boolean) => void;
};

type PathIssue = ReturnType<typeof pathDataIssue>;

const pathMessages = {
  'buildings pending': 'Waiting for building data',
  'terrain pending': 'Waiting for elevation data',
  'buildings failed': 'Building data unavailable',
  'terrain failed': 'Terrain data unavailable',
};

const bearingPathMessages = {
  ...pathMessages,
  'terrain pending': 'Waiting for terrain data',
};

export function requestPath(a: LatLon, b: LatLon, source: Omit<ProfileSource, 'groundAt'>, retry?: PathIssue) {
  if (!retry || retry === 'buildings failed') source.ensureBuildings?.([[a, b]], Boolean(retry));
  if (source.useTerrainElevation && (!retry || retry === 'terrain failed')) {
    const from = toLocalM(a), to = toLocalM(b);
    const steps = Math.max(1, Math.ceil(Math.hypot(to.xM - from.xM, to.yM - from.yM) / 5_000));
    const point = (t: number) => ({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
    for (let i = 0; i < steps; i++) {
      const start = point(i / steps), end = point((i + 1) / steps);
      const pad = 0.0001; // Include neighboring pixels used by bilinear sampling.
      source.ensureBox(
        { lat: Math.min(start.lat, end.lat) - pad, lon: Math.min(start.lon, end.lon) - pad },
        { lat: Math.max(start.lat, end.lat) + pad, lon: Math.max(start.lon, end.lon) + pad },
        ELEVATION_ZOOM, Boolean(retry),
      );
    }
  }
}

function usePathRequest(a: LatLon | undefined, b: LatLon | undefined, source: ProfileSource | undefined) {
  const { ensureBox, ensureBuildings, useTerrainElevation } = source ?? {};
  const aLat = a?.lat, aLon = a?.lon, bLat = b?.lat, bLon = b?.lon;
  useEffect(() => {
    if (!ensureBox || aLat === undefined || aLon === undefined || bLat === undefined || bLon === undefined) return;
    if (![aLat, aLon, bLat, bLon].every(Number.isFinite)) return;
    requestPath({ lat: aLat, lon: aLon }, { lat: bLat, lon: bLon }, { ensureBox, ensureBuildings, useTerrainElevation: Boolean(useTerrainElevation) });
  }, [aLat, aLon, bLat, bLon, ensureBox, ensureBuildings, useTerrainElevation]);
}

function RetryPath({ issue, tx, rx, source }: { issue: PathIssue; tx?: LatLon; rx?: LatLon; source?: ProfileSource }) {
  if (!tx || !rx || !source || (issue !== 'buildings failed' && issue !== 'terrain failed')) return null;
  return <button type="button" className="ghost" onClick={() => requestPath(tx, rx, source, issue)}>Retry</button>;
}

function activePathIssue(pair: Props['link']['pair'], source?: ProfileSource) {
  return pair && source ? pathDataIssue(pair.tx, pair.rx, source.groundAt, source.useTerrainElevation) : undefined;
}

/** True while the active pair's path data is still loading (not failed). */
export function pathPending(pair: Props['link']['pair'], source?: ProfileSource): boolean {
  const issue = activePathIssue(pair, source);
  return issue !== undefined && issue !== 'buildings failed' && issue !== 'terrain failed';
}

export function ActivePathNotice({ pair, source }: { pair: Props['link']['pair']; source?: ProfileSource }) {
  usePathRequest(pair?.tx, pair?.rx, source);
  const issue = activePathIssue(pair, source);
  if (!issue) return null;
  const failed = issue === 'buildings failed' || issue === 'terrain failed';
  return <p className="muted" role="status"><small>{failed ? pathMessages[issue] : 'Loading path data. Results may change.'}</small>
    {failed && <> <RetryPath issue={issue} tx={pair?.tx} rx={pair?.rx} source={source} /></>}
  </p>;
}

const reading = (value: number, unit: string) => Number.isFinite(value) ? `${formatNumber(value)} ${unit}` : 'Unavailable';
const signed = (value: number) => `${value > 0 ? '+' : ''}${formatNumber(value)}`;

type SolveProps = Props & { profileSource?: ProfileSource; solveState: LinkState & Pick<AppState, 'calculator'> };

export function SolveTarget({ link, result, details, objective, editInput, profileSource, solveState, open }: SolveProps & { open: boolean }) {
  const { inputs, pair, txGainNote, rxGainNote } = link;
  const desired = objective === 'desired';
  const [custom, setCustom] = useState(false);
  const [marginDb, setMarginDb] = useState<number>();
  const [error, setError] = useState('');
  const targetDbm = calculatorTargetDbm(inputs, objective, details.protectedLimitDbm, custom ? marginDb : undefined);
  const groundAt = profileSource?.groundAt;
  const settings = solveState.calculator ?? DEFAULT_CALCULATOR;
  const eirpLimitDbm = settings.eirpLimitEnabled ? settings.eirpLimitDbm : undefined;
  const protectionMarginDb = details.protectionMarginDb;
  const solution = useMemo(() => open ? solveCalculatorTarget(inputs, result, targetDbm,
    pair && groundAt ? { state: solveState, groundAt, objective, pair } : undefined,
    { objective, protectionMarginDb, eirpLimitDbm },
  ) : null, [open, inputs, result, targetDbm, pair, solveState, groundAt, objective, protectionMarginDb, eirpLimitDbm]);
  const limitM = pair ? bearingScanLimitM(link, targetDbm) : NaN;
  let scanEnd: LatLon | undefined;
  if (open && pair && Number.isFinite(limitM)) {
    const from = toLocalM(pair.rx);
    const tx = toLocalM(pair.tx);
    const dx = tx.xM - from.xM, dy = tx.yM - from.yM;
    const length = Math.hypot(dx, dy);
    scanEnd = toLatLon({ xM: from.xM + (length ? dx / length : -1) * limitM, yM: from.yM + (length ? dy / length : 0) * limitM });
  }
  usePathRequest(pair?.rx, scanEnd, profileSource);
  if (!solution) return null;
  const distanceM = pair && !groundAt ? NaN : solution.distanceM;
  const canApplyDistance = distanceM > 0 && Number.isFinite(distanceM);
  const bearing = solution.bearingSolution;
  const pathIssue = activePathIssue(pair, profileSource);
  const distanceIssue = bearing?.waitingFor;
  const unavailable = distanceIssue ? `${bearingPathMessages[distanceIssue]} along this bearing`
    : (bearing?.hasPassing ? 'No passing separation extends to the coverage limit'
      : bearing?.terrainUnavailable && !Number.isFinite(bearing.verifiedToM) ? 'Terrain data is unavailable along this bearing'
      : pair && bearing ? 'No verified separation along this bearing meets the target' : 'Unavailable');
  const eirpReason = (overageDb: number) => overageDb > 0 ? `Exceeds the EIRP limit by ${formatNumber(overageDb)} dB` : undefined;
  const txPowerReason = eirpReason(solution.txPowerEirpOverageDb);
  const txGainReason = eirpReason(solution.txGainEirpOverageDb);
  const apply = (key: NumericInput, value: number, label: string, enabled: boolean, reason?: string) => (
    <button type="button" className="ghost" disabled={!enabled || Boolean(reason) || !Number.isFinite(value)} title={reason}
      aria-label={`Apply ${label}`} onClick={() => {
        if (!enabled || reason || !Number.isFinite(value)) return;
        if (key === 'distanceM' && pair && groundAt) {
          const status = verifyBearingDistance({ state: solveState, groundAt, objective, pair }, targetDbm, value);
          if (status !== 'passing') {
            setError(status in pathMessages ? pathMessages[status as keyof typeof pathMessages] : 'The solved distance could not be verified against the target.');
            return;
          }
        }
        if (key !== 'distanceM' && pair && groundAt) {
          const issue = activePathIssue(pair, profileSource);
          if (issue) {
            setError(pathMessages[issue]);
            return;
          }
          const pin = { txId: pair.tx.id, rxId: pair.rx.id, scope: 'pair' } as const;
          const edited = applyInputEdit(solveState, key, value, groundAt, pin);
          if (!edited.ok) {
            setError(edited.reason);
            return;
          }
          const candidate = activeLinkDetails(edited.state, groundAt, pin);
          const power = calculateLink(candidate.inputs, objective).receivedPowerDbm;
          const meetsTarget = desired ? power >= targetDbm - 1e-6
            : power < inputs.interferenceThresholdDbm && power <= targetDbm + 1e-6;
          if (!Number.isFinite(power) || !meetsTarget) {
            setError('The solved value could not be verified against the target.');
            return;
          }
        }
        setError(editInput(key, value) ?? '');
      }}>Apply</button>
  );

  return <div className="analysis-content">
    {desired && <label>Target <select value={custom ? 'custom' : 'required'} onChange={event => { setCustom(event.target.value === 'custom'); setError(''); }}>
      <option value="required">Required level</option><option value="custom">Custom margin</option>
    </select></label>}
    {desired && custom && <CommitField preservePrecision label="Margin above sensitivity" unit="dB" value={marginDb ?? inputs.fadeMarginTargetDb} onCommit={value => { setMarginDb(value); setError(''); return undefined; }} />}
    <p>{desired ? 'Target receive level' : 'Protected limit'} {reading(targetDbm, 'dBm')}</p>
    <p className="muted">{pair ? `Recalculates the link budget at sampled distances along this bearing, up to ${reading(limitM, 'm')}. ${desired ? 'Shows the farthest passing sample after refinement.' : 'Shows the nearest distance from which every sample passes, out to the farthest verified distance.'}` : 'Manual separation uses free-space path loss with other losses held fixed.'}</p>
    {!link.elevationKnown && <p className="muted">Elevation is unavailable for this link.</p>}
    {bearing?.coverageLimited && !bearing.waitingFor && Number.isFinite(bearing.verifiedToM) && bearing.verifiedToM < limitM &&
      <p className="muted">Verified out to {reading(bearing.verifiedToM / 1000, 'km')}. Terrain data is unavailable beyond that distance.</p>}
    <div className="solve-cards">
      <div className="solve-card">
        <h3>{desired ? 'Maximum slant range' : 'Minimum separation'}</h3>
        <strong role="status">{canApplyDistance ? reading(distanceM, 'm') : unavailable}</strong>
        {!distanceIssue && <p className="muted">{pair ? 'Along this bearing' : 'Free-space path'}</p>}
        {canApplyDistance && solution.currentEirpOverageDb > 0 && <p className="field-note warning">Current EIRP is {formatNumber(solution.currentEirpOverageDb)} dB over the limit. This distance uses the current power.</p>}
        <RetryPath issue={distanceIssue} tx={pair?.rx} rx={scanEnd} source={profileSource} />
        {apply('distanceM', distanceM, 'solved distance', canApplyDistance)}
      </div>
      <div className="solve-card">
        <h3>{desired ? 'Minimum Tx power' : 'Maximum Tx power'}</h3>
        <strong>{pathIssue ? pathMessages[pathIssue] : reading(solution.transmitPowerDbm, 'dBm')}</strong>
        <p className="muted">Fixed path losses</p>
        <RetryPath issue={pathIssue} tx={pair?.tx} rx={pair?.rx} source={profileSource} />
        {solution.powerCappedByEirp && eirpLimitDbm !== undefined && <p className="field-note">Capped by the {formatNumber(eirpLimitDbm)} dBm EIRP limit.</p>}
        {txPowerReason && <p className="field-note warning">{desired ? 'Infeasible: ' : ''}{txPowerReason}</p>}
        {apply('transmitPowerDbm', solution.transmitPowerDbm, 'solved Tx power', !pathIssue, txPowerReason)}
      </div>
      <div className="solve-card">
        <h3>Change in combined Tx + Rx gain</h3>
        <strong>{pathIssue ? pathMessages[pathIssue] : Number.isFinite(solution.gainChangeDb) ? `${signed(solution.gainChangeDb)} dB` : 'Unavailable'}</strong>
        <p className="muted">Fixed path losses</p>
        {txGainNote ? <p className="muted">Tx gain. {txGainNote}</p> : <div>Tx gain {apply('txGainDbi', inputs.txGainDbi + solution.gainChangeDb, 'gain change to Tx', !pathIssue, txGainReason)}
          {txGainReason && <p className="field-note warning">{txGainReason}</p>}
        </div>}
        {rxGainNote ? <p className="muted">Rx gain. {rxGainNote}</p> : <div>Rx gain {apply('rxGainDbi', inputs.rxGainDbi + solution.gainChangeDb, 'gain change to Rx', !pathIssue)}</div>}
      </div>
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}

export function BudgetTable({ link, result, details, objective }: Omit<Props, 'editInput'>) {
  const [showZeroRows, setShowZeroRows] = useState(false);
  const targetDbm = calculatorTargetDbm(link.inputs, objective, details.protectedLimitDbm);
  const steps = budgetSteps(link.inputs, result, details.losses);
  const levels = [targetDbm, ...steps.map(step => step.levelDbm)];
  const available = levels.every(Number.isFinite);
  const min = Math.min(...levels) - 5;
  const span = Math.max(...levels) + 5 - min;
  const percent = (level: number) => 100 * (level - min) / span;
  const zero = Math.max(0, Math.min(100, percent(0)));
  const zeroRows = steps.filter(step => step.changeDb === 0).length;

  return <>
    <b>{details.pairName}</b>
    <p>{objective === 'desired' ? 'Required level' : 'Protected limit'} {reading(targetDbm, 'dBm')}</p>
    {!available && <p className="muted">The waterfall requires a complete link budget. The table below shows a partial budget.</p>}
    {zeroRows > 0 && <button type="button" className="ghost" aria-controls="calculator-budget-table" onClick={() => setShowZeroRows(current => !current)}>
      {showZeroRows ? 'Hide zero rows' : `Show ${zeroRows} zero rows`}
    </button>}
    <div className="analysis-table-scroll">
      <table className="budget-table" id="calculator-budget-table" aria-label={available ? 'Link budget steps' : 'Partial link budget steps'}>
        <thead><tr><th scope="col">Step</th><td aria-hidden="true" /><th scope="col">Change (dB)</th><th scope="col">Level (dBm)</th></tr></thead>
        <tbody>{steps.map(({ label, changeDb, levelDbm }, index) => {
          const end = percent(levelDbm);
          const start = changeDb === null ? zero : percent(steps[index - 1].levelDbm);
          const barClass = changeDb === null ? 'bar-level' : changeDb < 0 ? 'bar-loss' : 'bar-gain';
          return <tr key={label} hidden={changeDb === 0 && !showZeroRows}>
            <th scope="row">{label}</th>
            <td className="budget-bar-cell" aria-hidden="true">{available && <>
              <span className={barClass} style={{ left: `${Math.min(start, end)}%`, width: `${Math.abs(end - start)}%` }} />
              <span className="bar-target" style={{ left: `${percent(targetDbm)}%` }} />
            </>}</td>
            <td>{changeDb === null ? '—' : signed(changeDb)}</td>
            <td>{formatNumber(levelDbm)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}

function ClearanceReadout({ clearance }: { clearance: ClearanceResult }) {
  const { fromTxM } = clearance;
  return <div className="metric-grid clearance-grid">
    <ReadoutTile label="60% clearance rule" value={clearance.passes ? 'Pass' : 'Fail'} unit="" tone={clearance.passes ? 'good' : 'danger'} />
    <ReadoutTile label="Clearance as % of F1" value={formatNumber(clearance.clearancePercent)} unit="%" />
    <ReadoutTile label="First Fresnel radius" value={formatNumber(clearance.radiusM)} unit="m" />
    {fromTxM !== undefined && <ReadoutTile label="Limiting obstruction" value={formatNumber(fromTxM)} unit="m" note="Distance from Tx" />}
  </div>;
}

function LinkedProfile({ pair, frequencyGhz, source, sampler, clearance }: { pair: NonNullable<Props['link']['pair']>; frequencyGhz: number; source: ProfileSource; sampler: GroundAt; clearance: ClearanceResult | null }) {
  const { tx, rx } = pair;
  const { useTerrainElevation, ensureBox } = source;
  useEffect(() => {
    if (useTerrainElevation) ensureBox(
      { lat: Math.min(tx.lat, rx.lat), lon: Math.min(tx.lon, rx.lon) },
      { lat: Math.max(tx.lat, rx.lat), lon: Math.max(tx.lon, rx.lon) },
      ELEVATION_ZOOM,
    );
  }, [tx.lat, tx.lon, rx.lat, rx.lon, ensureBox, useTerrainElevation]);
  if (!Number.isFinite(frequencyGhz) || frequencyGhz <= 0) return <p>Path profile unavailable. Enter a positive frequency.</p>;
  return <>
    {clearance ? <ClearanceReadout clearance={clearance} /> : <p>Limiting clearance unavailable. An interior elevation sample is needed.</p>}
    <Suspense fallback={<p>Loading path profile…</p>}>
      <PathProfileChart tx={tx} rx={rx} groundAt={sampler} frequencyGhz={frequencyGhz} />
    </Suspense>
  </>;
}

export function useClearance(link: Props['link'], result: LinkResult, profileSource: ProfileSource | undefined, active: boolean) {
  const [obstructionM, setObstructionM] = useState<number>();
  const [heightM, setHeightM] = useState(0);
  const [lastPairKey, setLastPairKey] = useState<string | null>(null);
  const { inputs, pair } = link;
  const tx = pair?.tx;
  const rx = pair?.rx;
  const pairKey = tx && rx ? JSON.stringify([tx.id, rx.id]) : null;
  useEffect(() => {
    setLastPairKey(previous => active || previous === pairKey ? pairKey : null);
  }, [active, pairKey]);

  const { groundAt, useTerrainElevation } = profileSource ?? {};
  const sampler = useMemo(() => groundAt && (useTerrainElevation ? groundAt : flatGround(groundAt)), [groundAt, useTerrainElevation]);
  const frequencyGhz = inputs.frequencyGhz;
  const includeProfile = active || pairKey === lastPairKey;
  const profileClearance = useMemo(() =>
    tx && rx && sampler && includeProfile && Number.isFinite(frequencyGhz) && frequencyGhz > 0
      ? limitingClearance(tx, rx, sampler, frequencyGhz)
      : null,
  [tx, rx, sampler, includeProfile, frequencyGhz]);
  const fromTxM = obstructionM ?? inputs.distanceM / 2;
  const clearance = pair ? profileClearance : fresnelClearance(inputs.distanceM, fromTxM, heightM, result.wavelengthM);
  return { clearance, sampler, fromTxM, heightM, setObstructionM, setHeightM };
}

export function FresnelSection({ link, profileSource, active, data }: Pick<Props, 'link'> & { profileSource?: ProfileSource; active: boolean; data: ReturnType<typeof useClearance> }) {
  const { inputs, pair } = link;
  const { clearance, sampler, fromTxM, heightM, setObstructionM, setHeightM } = data;
  if (pair) {
    if (!active) return null;
    return profileSource && sampler
      ? <LinkedProfile pair={pair} frequencyGhz={inputs.frequencyGhz} source={profileSource} sampler={sampler} clearance={clearance} />
      : <p>Path profile unavailable.</p>;
  }

  return <>
    {clearance ? <ClearanceReadout clearance={clearance} /> : <p>Clearance unavailable. Use a valid link and an obstruction between Tx and Rx.</p>}
    <div className="form-grid two">
      <CommitField preservePrecision label="Obstruction distance from Tx" unit="m" value={fromTxM} onCommit={value => {
        if (value <= 0 || value >= inputs.distanceM) return 'Enter a distance between Tx and Rx.';
        setObstructionM(value);
        return undefined;
      }} />
      <CommitField preservePrecision label="Obstruction height relative to the direct ray" unit="m" help="Positive above the ray, negative below it." value={heightM} onCommit={value => { setHeightM(value); return undefined; }} />
    </div>
  </>;
}

export function SensitivityTable({ link, result, objective, details }: Omit<Props, 'editInput'>) {
  const targetDbm = calculatorTargetDbm(link.inputs, objective, details.protectedLimitDbm);
  const rows = inputSensitivity(link.inputs, objective, targetDbm, link.manualOtherLossDb);
  const maxChange = Math.max(0, ...rows.flatMap(({ lowDb, highDb }) => [lowDb, highDb].filter(Number.isFinite).map(Math.abs)));
  const bar = (value: number) => maxChange > 0 && Number.isFinite(value) && value !== 0
    ? <span className={value > 0 ? 'bar-gain' : 'bar-loss'} style={{ width: `${100 * Math.abs(value) / maxChange}%` }} />
    : null;

  return <>
    <p className="muted">Change in headroom {objective === 'desired' ? 'above required level' : 'below protected limit'} (dB), with other inputs and losses held fixed. Loss reductions stop at zero.</p>
    {Number.isFinite(result.receivedPowerDbm) && Number.isFinite(targetDbm) ? <div className="analysis-table-scroll">
      <table className="sensitivity-table" aria-label="Changes in objective headroom">
        <thead><tr><th scope="col">Input</th><th scope="col">Decrease</th><td aria-hidden="true" /><th scope="col">Increase</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.label}>
          <th scope="row">{row.label}</th>
          <td><small>{row.lowLabel}</small><strong>{signed(row.lowDb)} dB</strong></td>
          <td aria-hidden="true"><div className="sensitivity-bars"><div>{bar(row.lowDb)}</div><div>{bar(row.highDb)}</div></div></td>
          <td><small>{row.highLabel}</small><strong>{signed(row.highDb)} dB</strong></td>
        </tr>)}</tbody>
      </table>
    </div> : <p>Input sensitivity unavailable.</p>}
  </>;
}
