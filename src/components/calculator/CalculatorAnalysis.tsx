import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { LinkObjective } from '../../types';
import { activeLinkDetails, applyInputEdit, type LinkState } from '../../lib/activeLink';
import { flatGround } from '../../lib/buildings';
import { bearingScanLimitM, budgetSteps, calculatorTargetDbm, fresnelClearance, inputSensitivity, limitingClearance, pathDataIssue, solveCalculatorTarget, verifyBearingDistance, type calculatorDetails } from '../../lib/calculatorExtras';
import { ELEVATION_ZOOM, type GroundAt } from '../../lib/elevation';
import { toLatLon, toLocalM, type LatLon } from '../../lib/geo';
import { calculateLink, formatNumber, type LinkResult } from '../../lib/rf';
import { CommitField } from '../ui';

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

function requestPath(a: LatLon, b: LatLon, source: Omit<ProfileSource, 'groundAt'>, retry?: PathIssue) {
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

export function ActivePathNotice({ pair, source }: { pair: Props['link']['pair']; source?: ProfileSource }) {
  usePathRequest(pair?.tx, pair?.rx, source);
  const issue = activePathIssue(pair, source);
  if (!issue) return null;
  const failed = issue === 'buildings failed' || issue === 'terrain failed';
  return <p className="muted" role="status"><small>{failed ? pathMessages[issue] : 'Path data loading - results may change'}</small>
    {failed && <> <RetryPath issue={issue} tx={pair?.tx} rx={pair?.rx} source={source} /></>}
  </p>;
}

const reading = (value: number, unit: string) => Number.isFinite(value) ? `${formatNumber(value)} ${unit}` : 'Unavailable';
const signed = (value: number) => `${value > 0 ? '+' : ''}${formatNumber(value)}`;

type SolveProps = Props & { profileSource?: ProfileSource; solveState: LinkState };

function SolveTarget({ link, result, details, objective, editInput, profileSource, solveState, open }: SolveProps & { open: boolean }) {
  const { inputs, pair, txGainNote, rxGainNote } = link;
  const desired = objective === 'desired';
  const [custom, setCustom] = useState(false);
  const [marginDb, setMarginDb] = useState<number>();
  const [error, setError] = useState('');
  const targetDbm = calculatorTargetDbm(inputs, objective, details.protectedLimitDbm, custom ? marginDb : undefined);
  const groundAt = profileSource?.groundAt;
  const solution = useMemo(() => open ? solveCalculatorTarget(inputs, result, targetDbm,
    pair && groundAt ? { state: solveState, groundAt, objective, pair } : undefined,
  ) : null, [open, inputs, result, targetDbm, pair, solveState, groundAt, objective]);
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
  const unavailable = (distanceIssue && pathMessages[distanceIssue])
    ?? (bearing?.hasPassing ? 'No passing separation extends to the coverage limit'
      : bearing?.terrainUnavailable && !Number.isFinite(bearing.verifiedToM) ? 'Terrain data is unavailable along this bearing'
      : pair && bearing ? 'No verified separation along this bearing meets the target' : 'Unavailable');
  const apply = (key: NumericInput, value: number, label: string, enabled = true) => (
    <button type="button" className="ghost" disabled={!enabled || !Number.isFinite(value)}
      aria-label={`Apply ${label}`} onClick={() => {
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
          if (!Number.isFinite(power) || Math.abs(power - targetDbm) > 1e-6) {
            setError('The solved value could not be verified against the target.');
            return;
          }
        }
        setError(editInput(key, value) ?? '');
      }}>Apply</button>
  );

  return <div className="calculator-detail-content">
    {desired && <label>Target <select value={custom ? 'custom' : 'required'} onChange={event => { setCustom(event.target.value === 'custom'); setError(''); }}>
      <option value="required">Required level</option><option value="custom">Custom margin</option>
    </select></label>}
    {desired && custom && <CommitField preservePrecision label="Margin above sensitivity" unit="dB" value={marginDb ?? inputs.fadeMarginTargetDb} onCommit={value => { setMarginDb(value); setError(''); return undefined; }} />}
    <p>{desired ? 'Target receive level' : 'Protected limit'} {reading(targetDbm, 'dBm')}</p>
    <p className="muted">{pair ? `Recalculates the link budget at sampled distances along this bearing, up to ${reading(limitM, 'm')}. ${desired ? 'Shows the farthest passing sample after refinement.' : 'Shows the start of the passing samples that extend to the farthest verified distance.'}` : 'Manual separation uses free-space path loss with other losses held fixed.'}</p>
    {!link.elevationKnown && <p className="muted">Elevation is unavailable for this link.</p>}
    {bearing?.coverageLimited && !bearing.waitingFor && Number.isFinite(bearing.verifiedToM) && bearing.verifiedToM < limitM &&
      <p className="muted">Verified out to {reading(bearing.verifiedToM / 1000, 'km')}. Terrain data is unavailable beyond that distance.</p>}
    <dl className="calculator-readouts">
      <div><dt>{desired ? 'Maximum slant range' : 'Minimum separation'}{pair && ' along this bearing'}</dt><dd>{canApplyDistance ? reading(distanceM, 'm') : unavailable} <RetryPath issue={distanceIssue} tx={pair?.rx} rx={scanEnd} source={profileSource} /> {apply('distanceM', distanceM, 'solved distance', canApplyDistance)}</dd></div>
      <div><dt>{desired ? 'Minimum Tx power' : 'Maximum Tx power'} (fixed path losses)</dt><dd>{pathIssue ? pathMessages[pathIssue] : reading(solution.transmitPowerDbm, 'dBm')} <RetryPath issue={pathIssue} tx={pair?.tx} rx={pair?.rx} source={profileSource} /> {apply('transmitPowerDbm', solution.transmitPowerDbm, 'solved Tx power', !pathIssue)}</dd></div>
      <div><dt>Change in combined Tx + Rx gain (fixed path losses)</dt><dd>{pathIssue ? pathMessages[pathIssue] : Number.isFinite(solution.gainChangeDb) ? `${signed(solution.gainChangeDb)} dB` : 'Unavailable'}</dd></div>
    </dl>
    <div className="calculator-solve-gains">
      {txGainNote ? <p>Tx gain. {txGainNote}</p> : <div>Tx gain {apply('txGainDbi', inputs.txGainDbi + solution.gainChangeDb, 'gain change to Tx', !pathIssue)}</div>}
      {rxGainNote ? <p>Rx gain. {rxGainNote}</p> : <div>Rx gain {apply('rxGainDbi', inputs.rxGainDbi + solution.gainChangeDb, 'gain change to Rx', !pathIssue)}</div>}
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}

function BudgetWaterfall({ link, result, details, objective }: Props) {
  const targetDbm = calculatorTargetDbm(link.inputs, objective, details.protectedLimitDbm);
  const steps = budgetSteps(link.inputs, result, details.losses);
  const levels = [targetDbm, ...steps.map(step => step.levelDbm)];
  const available = levels.every(Number.isFinite);
  const min = Math.min(...levels);
  const span = Math.max(1, Math.max(...levels) - min);
  const x = (level: number) => 12 + 296 * ((level - min) / span);
  const height = steps.length * 17 + 10;

  return <details>
    <summary>Budget waterfall</summary>
    <div className="calculator-detail-content">
      {available ? <>
        <p>{objective === 'desired' ? 'Required level' : 'Protected limit'} {reading(targetDbm, 'dBm')} (dashed line)</p>
        <svg className="calculator-waterfall" viewBox={`0 0 320 ${height}`} aria-hidden="true">
          <path d={`M ${x(targetDbm)} 0 V ${height}`} stroke="currentColor" strokeDasharray="4 3" />
          {steps.map(({ label, changeDb, levelDbm }, index) => {
            const y = 12 + index * 17;
            const end = x(levelDbm);
            const start = index ? x(steps[index - 1].levelDbm) : end;
            return <g key={label}>
              {index > 0 && <path d={`M ${start} ${y - 17} V ${y}`} stroke="currentColor" opacity=".45" />}
              {changeDb !== null && <path d={`M ${start} ${y} H ${end}`} stroke={changeDb < 0 ? 'var(--red)' : 'var(--green)'} strokeWidth="5" />}
              <circle cx={end} cy={y} r="3" fill="currentColor" />
              <text x={end < 24 ? end + 6 : end - 6} y={y - 3} textAnchor={end < 24 ? 'start' : 'end'} fill="currentColor" fontSize="9">{index + 1}</text>
            </g>;
          })}
        </svg>
        <table className="calculator-table" aria-label="Budget waterfall values">
          <thead><tr><th scope="col">Step</th><th scope="col">Change (dB)</th><th scope="col">Level (dBm)</th></tr></thead>
          <tbody>{steps.map(({ label, changeDb, levelDbm }, index) => <tr key={label}><th scope="row">{index + 1}. {label}</th><td>{changeDb === null ? '—' : signed(changeDb)}</td><td>{formatNumber(levelDbm)}</td></tr>)}</tbody>
        </table>
      </> : <p>Budget waterfall unavailable.</p>}
    </div>
  </details>;
}

function ClearanceReadout({ clearance }: { clearance: NonNullable<ReturnType<typeof fresnelClearance>> }) {
  return <dl className="calculator-readouts">
    <div><dt>First Fresnel radius</dt><dd>{reading(clearance.radiusM, 'm')}</dd></div>
    <div><dt>Clearance as % of F1</dt><dd>{formatNumber(clearance.clearancePercent)}%</dd></div>
    <div><dt>60% clearance rule</dt><dd>{clearance.passes ? 'Pass' : 'Fail'}</dd></div>
  </dl>;
}

function LinkedProfile({ pair, frequencyGhz, source }: { pair: NonNullable<Props['link']['pair']>; frequencyGhz: number; source: ProfileSource }) {
  const { tx, rx } = pair;
  const { groundAt, useTerrainElevation, ensureBox } = source;
  const sampler = useMemo(() => useTerrainElevation ? groundAt : flatGround(groundAt), [groundAt, useTerrainElevation]);
  useEffect(() => {
    if (useTerrainElevation) ensureBox(
      { lat: Math.min(tx.lat, rx.lat), lon: Math.min(tx.lon, rx.lon) },
      { lat: Math.max(tx.lat, rx.lat), lon: Math.max(tx.lon, rx.lon) },
      ELEVATION_ZOOM,
    );
  }, [tx.lat, tx.lon, rx.lat, rx.lon, ensureBox, useTerrainElevation]);
  const clearance = useMemo(() => limitingClearance(tx, rx, sampler, frequencyGhz), [tx, rx, sampler, frequencyGhz]);
  if (!Number.isFinite(frequencyGhz) || frequencyGhz <= 0) return <p>Path profile unavailable. Enter a positive frequency.</p>;
  return <>
    <Suspense fallback={<p>Loading path profile…</p>}>
      <PathProfileChart tx={tx} rx={rx} groundAt={sampler} frequencyGhz={frequencyGhz} />
    </Suspense>
    {clearance ? <><p>Limiting obstruction at {reading(clearance.fromTxM, 'm')} from Tx along the ground profile.</p><ClearanceReadout clearance={clearance} /></> : <p>Limiting clearance unavailable. An interior elevation sample is needed.</p>}
  </>;
}

function FresnelSection({ link, result, profileSource }: Pick<Props, 'link' | 'result'> & { profileSource?: ProfileSource }) {
  const [open, setOpen] = useState(false);
  const [obstructionM, setObstructionM] = useState<number>();
  const [heightM, setHeightM] = useState(0);
  const { inputs, pair } = link;
  const fromTxM = obstructionM ?? inputs.distanceM / 2;
  const clearance = fresnelClearance(inputs.distanceM, fromTxM, heightM, result.wavelengthM);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Fresnel clearance and path profile</summary>
    <div className="calculator-detail-content">
      {pair ? open && (profileSource ? <LinkedProfile pair={pair} frequencyGhz={inputs.frequencyGhz} source={profileSource} /> : <p>Path profile unavailable.</p>) : <>
        <CommitField preservePrecision label="Obstruction distance from Tx" unit="m" value={fromTxM} onCommit={value => {
          if (value <= 0 || value >= inputs.distanceM) return 'Enter a distance between Tx and Rx.';
          setObstructionM(value);
          return undefined;
        }} />
        <CommitField preservePrecision label="Obstruction height relative to the direct ray" unit="m" help="Positive above the ray, negative below it." value={heightM} onCommit={value => { setHeightM(value); return undefined; }} />
        {clearance ? <ClearanceReadout clearance={clearance} /> : <p>Clearance unavailable. Use a valid link and an obstruction between Tx and Rx.</p>}
      </>}
    </div>
  </details>;
}

function SensitivityTable({ link, result, objective, details }: Props) {
  const targetDbm = calculatorTargetDbm(link.inputs, objective, details.protectedLimitDbm);
  const rows = inputSensitivity(link.inputs, objective, targetDbm, link.manualOtherLossDb);
  return <details>
    <summary>Per-input sensitivity</summary>
    <div className="calculator-detail-content">
      <p className="muted">Change in headroom {objective === 'desired' ? 'above required level' : 'below protected limit'} (dB), with other inputs and losses held fixed. Loss reductions stop at zero.</p>
      {Number.isFinite(result.receivedPowerDbm) && Number.isFinite(targetDbm) ? <table className="calculator-table" aria-label="Changes in objective headroom">
        <thead><tr><th scope="col">Input</th><th scope="col">Decrease</th><th scope="col">Increase</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.lowLabel}<br /><strong>{signed(row.lowDb)} dB</strong></td><td>{row.highLabel}<br /><strong>{signed(row.highDb)} dB</strong></td></tr>)}</tbody>
      </table> : <p>Input sensitivity unavailable.</p>}
    </div>
  </details>;
}

export function CalculatorAnalysis({ profileSource, solveState, ...props }: SolveProps) {
  const [solveOpen, setSolveOpen] = useState(false);
  return <>
    <details onToggle={event => setSolveOpen(event.currentTarget.open)}>
      <summary>Solve for a target</summary>
      <SolveTarget {...props} profileSource={profileSource} solveState={solveState} open={solveOpen} />
    </details>
    <BudgetWaterfall {...props} />
    <FresnelSection link={props.link} result={props.result} profileSource={profileSource} />
    <SensitivityTable {...props} />
  </>;
}
