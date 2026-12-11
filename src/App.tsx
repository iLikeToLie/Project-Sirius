import pkg from '../package.json';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Antenna, BookOpen, Calculator, ChartLine, Download, FileDown, Github,
  MapPinned, Radar, RadioTower, RotateCcw, Save, Signal, Upload,
} from 'lucide-react';
import { DEFAULT_CALCULATOR, freshDefaultState } from './data/defaults';
import { calculateLink, calculatePlacements, distanceSweep, formatNumber, gainSweep } from './lib/rf';
import { ActivePathNotice, pathPending, requestPath, useClearance, type ProfileSource } from './components/calculator/CalculatorAnalysis';
import { CalculatorWorkspace } from './components/calculator/CalculatorWorkspace';
import { editStandaloneInput, pairName, standaloneCalculator, updateStandalone } from './lib/calculatorWorkspace';
import { CalculatorChannel } from './components/calculator/CalculatorChannel';
import { LimitsSection, ReceiverSection } from './components/calculator/CalculatorInputs';
import { CalculatorAnalysisPanel, useCalculatorAnalysisTab } from './components/calculator/CalculatorAnalysisPanel';
import { calculatorDetails, formatLinearPower, formatLinkBudget } from './lib/calculatorExtras';
import { normalizeState, validateImport } from './lib/state';
import { CommitField, NumberField, ReadoutTile, StatusBadge, statusTone, Toggle } from './components/ui';
import { isBoolean, oneOf, usePref } from './components/usePref';
import { activeLinkDetails, applyInputEdit, linkedObjective, linkedStatus, manualLinkDetails, pinForEdit, type LinkPin } from './lib/activeLink';
import { trackMap } from './lib/antenna';
import { assessReceiver, effectiveMarginDb } from './lib/interference';
import { effectiveObjective, evaluatePairs, resolveDesiredTxs } from './lib/sensors';
import { debouncedSave } from './lib/debouncedSave';
import { useBuildingTiles } from './components/map/useBuildingTiles';
import { buildingsActive, sensorPaths, withBuildings } from './lib/buildings';
import { useElevationTiles } from './components/map/useElevationTiles';
import type { MapSession } from './components/map/SensorMap';
import type { AppState, CalculatorModelSettings, StandaloneCalculator, LinkInputs, LinkObjective, PlacementScenario, ScreeningStatus } from './types';

// MapLibre is large; load the map only when the Link workspace opens.
const MapWorkspace = lazy(() => import('./components/map/MapWorkspace').then((m) => ({ default: m.MapWorkspace })));

const AntennasTab = lazy(() => import('./components/AntennasTab').then((m) => ({ default: m.AntennasTab })));
const SweepChart = lazy(() => import('./components/SweepChart'));

const STORAGE_KEY = 'friis-rf-planner-v3-state';
const REPO_URL = 'https://github.com/iLikeToLie/Project-Sirius';
const WORKBOOK_URL = `${REPO_URL}/raw/main/Friis_RF_Link_and_Interference_Calculator_v3.xlsx`;
type View = 'calculator' | 'workspace' | 'antennas' | 'distance' | 'gain' | 'placement' | 'guide';

function loadState(): AppState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? normalizeState(JSON.parse(saved)) : freshDefaultState();
  } catch {
    return freshDefaultState();
  }
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="field"><span>{label}</span><input type="text" value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

function App() {
  const [state, setState] = useState<AppState>(loadState);
  const [replacement, setReplacement] = useState(0);
  const mapSession = useRef<MapSession>({});
  const [scenarioSave] = useState(() => debouncedSave((value: AppState) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  }));
  const [calculatorMode, setCalculatorMode] = usePref('calculator-mode', 'standalone', oneOf('standalone', 'linked'));
  const standalone = calculatorMode === 'standalone';
  const manual = standaloneCalculator(state);
  const [view, setView] = useState<View>('calculator');
  const [savedFlash, setSavedFlash] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // Keep the active tab visible when the nav is a scrollable strip (narrow screens).
  useEffect(() => { const strip = navRef.current; const active = strip?.querySelector<HTMLElement>('button.active'); if (strip && active && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [view]);
  const elevation = useElevationTiles();
  const buildings = useBuildingTiles();
  const withBuildingsOn = buildingsActive(state.map);
  const groundAt = useMemo(() => withBuildings(elevation.groundAt, withBuildingsOn ? buildings.buildingAt : undefined), [elevation.groundAt, buildings.buildingAt, withBuildingsOn]);
  useEffect(() => { if (withBuildingsOn) buildings.ensurePaths(sensorPaths(state.map.sensors), false); }, [state.map.sensors, withBuildingsOn, buildings.ensurePaths]);
  // The Calculator's active link needs sensor ground heights even when the map is not open.
  useEffect(() => { if (state.map.useTerrainElevation) elevation.ensure(state.map.sensors); }, [state.map.sensors, state.map.useTerrainElevation, elevation.ensure]);
  // A transmitter the user is editing stays the active one even if the edit would re-rank the links.
  const [pin, setPin] = useState<LinkPin | null>(null);
  useEffect(() => setPin(current => current?.rxId === state.map.selectedId ? current : null), [state.map.selectedId]);
  // Invalidate removed endpoints; legacy link-selector pins also expire outside the desired set.
  useEffect(() => {
    if (!pin) return;
    const rx = state.map.sensors.find((s) => s.id === pin.rxId);
    const candidates = pin.scope === 'pair' ? state.map.sensors.filter(s => s.role === 'tx') : rx ? resolveDesiredTxs(state.map, rx, groundAt) : [];
    if (rx?.role !== 'rx' || !candidates.some(s => s.id === pin.txId)) setPin(null);
  }, [pin, state.map, groundAt]);
  const showsSweep = view === 'distance' || view === 'gain';
  const calculator = view === 'calculator' || showsSweep ? state.calculator : undefined;
  const readsObjective = view === 'calculator' || view === 'placement';
  const linkMap = useMemo(() => readsObjective ? trackMap(state.map) : state.map, [readsObjective, state.map]);
  const workspaceLink = useMemo(() => activeLinkDetails({ inputs: state.inputs, map: linkMap, calculator }, groundAt, pin),
    [state.inputs, linkMap, calculator, groundAt, pin]);
  const workspacePair = workspaceLink.pair;
  const workspaceRx = workspacePair?.rx;
  const workspaceTxId = workspacePair?.tx.id;
  const rxPairs = useMemo(() => readsObjective && workspaceRx ? evaluatePairs({
    ...linkMap, sensors: linkMap.sensors.filter(sensor => sensor.role === 'tx' || sensor.id === workspaceRx.id),
  }, state.inputs, groundAt) : [], [readsObjective, workspaceRx, linkMap, state.inputs, groundAt]);
  const workspacePath = rxPairs.find(path => path.txId === workspaceTxId);
  const workspaceObjective = readsObjective && workspaceRx ? linkedObjective(linkMap, workspaceRx, workspacePath) : state.linkObjective;
  const link = useMemo(() => standalone ? manualLinkDetails(manual.inputs, manual.channel) : workspaceLink,
    [standalone, manual.inputs, manual.channel, workspaceLink]);
  const viewState = useMemo(() => ({ ...state, inputs: link.inputs }), [state, link.inputs]);
  const { pair } = link;
  const rx = pair?.rx;
  const txId = pair?.tx.id;
  const displayedPair = standalone ? undefined : workspacePath;
  const objective = standalone ? manual.objective : workspaceObjective;
  const sweepAvoidance = showsSweep && (rx
    ? !resolveDesiredTxs(linkMap, rx, groundAt).some(tx => tx.id === txId)
    : objective === 'avoidance');
  const sweepProtectedLimit = sweepAvoidance ? link.inputs.interferenceThresholdDbm
    - (rx ? effectiveMarginDb(linkMap, rx) : (standalone ? manual : calculator ?? DEFAULT_CALCULATOR).protectionMarginDb) : undefined;
  const profileSource = { groundAt, useTerrainElevation: state.map.useTerrainElevation, ensureBox: elevation.ensureBox,
    ensureBuildings: withBuildingsOn ? buildings.ensurePaths : undefined };
  const result = useMemo(() => {
    const calculated = displayedPair?.result ?? calculateLink(link.inputs, objective);
    if (view !== 'calculator' || !pair) return calculated;
    const assessment = assessReceiver(linkMap, pair.rx, rxPairs);
    return { ...calculated, status: linkedStatus(pair, displayedPair, assessment, objective, calculated.status) };
  }, [view, pair, linkMap, rxPairs, displayedPair, link.inputs, objective]);

  // Desired-link C/I also needs the terrain along the other transmitters' paths.
  useEffect(() => {
    if (view !== 'calculator' || objective !== 'desired' || !rx || !linkMap.useTerrainElevation || linkMap.propagationModel !== 'terrain') return;
    for (const tx of linkMap.sensors) {
      if (tx.role === 'tx' && tx.id !== txId) requestPath(tx, rx, { useTerrainElevation: true, ensureBox: elevation.ensureBox });
    }
  }, [view, objective, txId, rx, linkMap, elevation.ensureBox]);

  useLayoutEffect(() => {
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') scenarioSave.flush(); };
    window.addEventListener('pagehide', scenarioSave.flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', scenarioSave.flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      scenarioSave.flush();
    };
  }, [scenarioSave]);
  useLayoutEffect(() => { scenarioSave.schedule(state); }, [scenarioSave, state]);

  const editInput = <K extends keyof LinkInputs>(key: K, value: LinkInputs[K]): string | undefined => {
    if (standalone) {
      if (key === 'distanceM' && (value as number) <= 0) return 'Enter a separation greater than zero.';
      setState(current => editStandaloneInput(current, key, value));
      return undefined;
    }
    const held = pinForEdit(linkMap, groundAt, pair, key === 'distanceM' ? 'pair' : pin?.scope);
    const edited = applyInputEdit(state, key, value, groundAt, held);
    if (!edited.ok) return edited.reason;
    setPin(held);
    setState(edited.state);
    return undefined;
  };
  const setInput = <K extends keyof LinkInputs>(key: K, value: LinkInputs[K]) => { editInput(key, value); };
  const setObjective = (next: LinkObjective) => {
    if (next === objective) return;
    if (standalone) {
      setState(current => updateStandalone(current, settings => ({ ...settings, objective: next })));
      return;
    }
    if (!pair) {
      setState(current => ({ ...current, linkObjective: next }));
      return;
    }
    setPin(pinForEdit(linkMap, groundAt, pair, 'pair'));
    setState(current => ({ ...current, map: { ...current.map, sensors: current.map.sensors.map(rx => {
      if (rx.id !== pair.rx.id || rx.role !== 'rx') return rx;
      if (next === 'avoidance') return { ...rx, objective: next };
      if (effectiveObjective(current.map, rx) === 'avoidance') return { ...rx, objective: next, desiredTxIds: [pair.tx.id] };
      const desired = resolveDesiredTxs(current.map, rx, groundAt).map(tx => tx.id);
      return { ...rx, desiredTxIds: [...new Set([...desired, pair.tx.id])] };
    }) } }));
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${state.inputs.scenarioName.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'rf-scenario'}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1800);
  };

  const replaceScenario = (next: AppState) => {
    setPin(null);
    setState(next);
    setReplacement(current => current + 1);
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const imported = validateImport(JSON.parse(await file.text()));
      if (!imported) throw new Error('Invalid scenario');
      if (!window.confirm(`Replace the current scenario with ${file.name}? To keep the current one, cancel and export it first.`)) return;
      replaceScenario(imported);
    } catch {
      window.alert('This file is not a valid Friis RF Planner scenario.');
    }
  };

  const resetScenario = () => {
    if (!window.confirm('Reset everything to defaults? This clears Calculator inputs, placement rows, all map sensors and antenna models. To keep them, cancel and export first.')) return;
    replaceScenario(freshDefaultState());
  };

  const nav = [
    ['calculator', Calculator, 'Calculator', 'Calculator'], ['workspace', RadioTower, 'Link workspace', 'Link'], ['antennas', Radar, 'Antennas', 'Antennas'], ['distance', ChartLine, 'Distance sweep', 'Distance'], ['gain', Antenna, 'Gain sweep', 'Gain'],
    ['placement', MapPinned, 'Placements', 'Placements'], ['guide', BookOpen, 'Guide', 'Guide'],
  ] as const;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Signal size={22} /></div><div><strong>FRIIS RF</strong><span>LINK MISSION CONTROL</span></div></div>
        <span className="version-chip">WEB {pkg.version} · V3 MODEL</span>
        <nav className="section-nav" aria-label="Sections" ref={navRef}>{nav.map(([id, Icon, label, short]) => <button key={id} type="button" className={view === id ? 'active' : ''} aria-current={view === id ? 'page' : undefined} aria-label={label} title={label} onClick={() => setView(id)}><Icon size={16} aria-hidden="true" /><span className="nav-label-full" aria-hidden="true">{label}</span><span className="nav-label-short" aria-hidden="true">{short}</span></button>)}</nav>
        <div className="sidebar-note"><Activity size={18} /><p><b>Screening model</b><br />Free-space estimates support engineering review; they do not prove harmful interference.</p></div>
        <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer"><Github size={18} /> View repository</a>
      </aside>

      <main>
        <header className="topbar">
          <div><p className="eyebrow">RF LINK & INTERFERENCE SCREENING</p><h1>{nav.find(([id]) => id === view)?.[2]}</h1>
            {view === 'calculator' && <div className="calculator-mode">
              <div className="objective-toggle" role="group" aria-label="Calculator mode">
                <button type="button" className={standalone ? 'active' : ''} aria-pressed={standalone} onClick={() => setCalculatorMode('standalone')}>Standalone</button>
                <button type="button" className={standalone ? '' : 'active'} aria-pressed={!standalone} onClick={() => setCalculatorMode('linked')}>Linked to workspace</button>
              </div>
              {!standalone && <p className="muted">{workspacePair ? pairName(workspacePair) : 'No workspace pair selected'}</p>}
            </div>}
          </div>
          <div className="toolbar">
            <button className="ghost" title="Import scenario" aria-label="Import scenario" onClick={() => importRef.current?.click()}><Upload size={16} aria-hidden="true" /><span>Import</span></button>
            <input ref={importRef} hidden type="file" accept="application/json,.json" onChange={(event) => { void importJson(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            <button className="ghost" title="Export scenario" aria-label="Export scenario" onClick={downloadJson}><Save size={16} aria-hidden="true" /><span>{savedFlash ? 'Saved' : 'Export'}</span></button>
            <button className="ghost" title="Reset to defaults" aria-label="Reset to defaults" onClick={resetScenario}><RotateCcw size={16} aria-hidden="true" /><span>Reset</span></button>
            <a className="primary-button" href={WORKBOOK_URL} title="Download the Version 3 workbook"><Download size={16} aria-hidden="true" /><span>Workbook V3</span></a>
          </div>
        </header>

        <div className="content">
          {view === 'calculator' && <>
            {standalone && <CalculatorWorkspace state={state} setState={setState} standalone={manual} link={workspaceLink} objective={workspaceObjective} profileSource={profileSource} />}
            <CalculatorView state={state} setState={setState} setInput={setInput} editInput={editInput} result={result} link={link}
              objective={objective} setObjective={setObjective} standalone={standalone ? manual : undefined} profileSource={standalone ? undefined : profileSource} />
          </>}
          {view === 'workspace' && <Suspense fallback={<p className="muted">Loading map…</p>}><MapWorkspace replacement={replacement} mapSession={mapSession} state={state} setState={setState} elevation={elevation} buildings={buildings} pin={pin} setPin={setPin} onOpenAntennas={() => setView('antennas')} /></Suspense>}
          {view === 'antennas' && <Suspense fallback={<p className="muted">Loading antennas…</p>}><AntennasTab map={state.map} groundAt={groundAt} setMap={(update) => setState((current) => ({ ...current, map: update(current.map) }))} onOpenWorkspace={() => setView('workspace')} /></Suspense>}
          {view === 'distance' && <DistanceView state={viewState} setState={setState} protectedLimitDbm={sweepProtectedLimit} />}
          {view === 'gain' && <GainView state={viewState} setState={setState} protectedLimitDbm={sweepProtectedLimit} />}
          {view === 'placement' && <PlacementView state={viewState} setState={setState} objective={objective} />}
          {view === 'guide' && <GuideView />}
        </div>
      </main>
    </div>
  );
}

function receivedPowerSummary({ inputs, elevationKnown }: ReturnType<typeof activeLinkDetails>, result: ReturnType<typeof calculateLink>, objective: LinkObjective, protectedLimitDbm: number, pending: boolean) {
  if (pending) return 'Received power is provisional: path data is loading.';
  if (!elevationKnown) return 'Received power is provisional: elevation data missing.';
  if (!Number.isFinite(result.receivedPowerDbm)) return 'Received power is unavailable. Check the model inputs.';
  const number = (value: number) => formatNumber(value).replace('-', '−');
  const received = `Receives ${number(result.receivedPowerDbm)} dBm`;
  if (objective === 'avoidance') {
    const headroom = protectedLimitDbm - result.receivedPowerDbm;
    const comparison = headroom === 0 ? 'At the limit.' : `${number(Math.abs(headroom))} dB ${headroom > 0 ? 'below' : 'over'} the limit.`;
    return `${received}; protected limit ${number(protectedLimitDbm)} dBm. ${comparison}`;
  }
  const target = inputs.sensitivityDbm + inputs.fadeMarginTargetDb;
  const headroom = result.linkMarginDb - inputs.fadeMarginTargetDb;
  const comparison = headroom === 0 ? 'Meets the target.' : `${headroom > 0 ? 'Clears it' : 'Short'} by ${number(Math.abs(headroom))} dB.`;
  return `${received}; needs ${number(target)} dBm (sensitivity ${number(inputs.sensitivityDbm)} + ${number(inputs.fadeMarginTargetDb)} dB fade target). ${comparison}`;
}

export function CalculatorView({ state, setState, setInput, editInput, result, link, objective, setObjective, profileSource, standalone }: { standalone?: StandaloneCalculator; profileSource?: ProfileSource; link: ReturnType<typeof activeLinkDetails>; state: AppState; setState: React.Dispatch<React.SetStateAction<AppState>>; setInput: <K extends keyof LinkInputs>(key: K, value: LinkInputs[K]) => void; editInput: <K extends keyof LinkInputs>(key: K, value: LinkInputs[K]) => string | undefined; result: ReturnType<typeof calculateLink>; objective: LinkObjective; setObjective: (objective: LinkObjective) => void }) {
  const { elevationKnown, manualOtherLossDb, derivedOtherLossDb, txGainNote, rxGainNote, pair } = link;
  const settings = standalone ?? state.calculator ?? DEFAULT_CALCULATOR;
  const details = calculatorDetails({ map: state.map, calculator: settings }, link, result, standalone?.source ? 'Other loss (workspace snapshot)' : undefined);
  const waiting = pathPending(link.pair, profileSource);
  const summary = receivedPowerSummary(link, result, objective, details.protectedLimitDbm, waiting);
  const lossSource = link.pair ? 'the map link' : 'channel and polarization settings';
  const derivedLossNote = Number.isFinite(derivedOtherLossDb) ? derivedOtherLossDb > 0 ? `+ ${formatNumber(derivedOtherLossDb)} dB derived from ${lossSource}` : undefined : 'Derived loss unavailable';
  const pulledLossNote = standalone?.source && `${formatNumber(standalone.source.derivedLossDb)} dB derived from workspace at pull`;
  const otherLossNote = [pulledLossNote, derivedLossNote].filter(Boolean).join(' · ') || undefined;
  const headroom = details.eirpHeadroomDb;
  const eirpLimitStatus = !settings.eirpLimitEnabled ? undefined
    : headroom === null || !Number.isFinite(headroom) ? 'Unavailable'
    : headroom < 0 ? 'Over limit' : headroom > 0 ? 'Under limit' : 'At limit';
  const [analysisTab, setAnalysisTab] = useCalculatorAnalysisTab();
  const clearance = useClearance(link, result, profileSource, analysisTab === 'clearance');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timeout = window.setTimeout(() => setCopyStatus('idle'), 2000);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  const copyBudget = async () => {
    setCopyStatus('copying');
    try {
      await navigator.clipboard.writeText(formatLinkBudget(link.inputs, result, details, objective, pkg.version, clearance.clearance));
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };
  const updateSettings = (update: Partial<CalculatorModelSettings>) => setState(current => standalone
    ? updateStandalone(current, settings => ({ ...settings, ...update }))
    : { ...current, calculator: { ...(current.calculator ?? DEFAULT_CALCULATOR), ...update } });
  const updateNoiseFigure = (value: number) => {
    const rxId = pair?.rx.id;
    if (!rxId) {
      updateSettings({ noiseFigureDb: value });
      return;
    }
    setState(current => ({ ...current, map: { ...current.map, sensors: current.map.sensors.map(sensor =>
      sensor.id === rxId && sensor.role === 'rx' ? { ...sensor, noiseFigureDb: value } : sensor,
    ) } }));
  };
  return (<>
    <div className="calculator-layout">
      <LinkSchematic inputs={link.inputs} objective={objective} result={result} protectedLimitDbm={details.protectedLimitDbm} pending={waiting} standalone={Boolean(standalone)} />
      <div className="panel compact-objective-result"><p className="objective-summary">{summary}</p><StatusBadge status={result.status} pending={waiting} /></div>
      <section className="panel inputs-panel">
        <div className="panel-heading"><div><p className="eyebrow">MODEL INPUTS</p><h2>{link.inputs.scenarioName || 'Untitled scenario'}</h2></div><StatusBadge status={result.status} pending={waiting} /></div>
        <div className="objective-selector">
          <div><span>Link objective</span><p>{objective === 'desired' ? 'Tx and Rx should communicate: received power should reach sensitivity plus the fade margin target.' : 'Tx and Rx should stay isolated: received power should stay below the interference threshold minus the protection margin.'}</p></div>
          <div className="objective-toggle" role="group" aria-label="Link objective">
            <button type="button" className={objective === 'desired' ? 'active' : ''} aria-pressed={objective === 'desired'} onClick={() => setObjective('desired')}><Signal size={16} /> Desired communication</button>
            <button type="button" className={objective === 'avoidance' ? 'active' : ''} aria-pressed={objective === 'avoidance'} onClick={() => setObjective('avoidance')}><Antenna size={16} /> Interference avoidance</button>
          </div>
          {pair && <p className="linked-objective-note">From the Link workspace: {pair.rx.name} {objective === 'desired' ? 'judges this link as desired' : 'treats this Tx as an interferer'}. Changing the objective here also changes it on {pair.rx.name}.</p>}
        </div>
        <div className="form-section"><h3>Scenario</h3><div className="form-grid three"><TextField label="Scenario or link name" value={link.inputs.scenarioName} onChange={(value) => setInput('scenarioName', value)} /><TextField label="Tx location / identifier" value={link.inputs.txId} onChange={(value) => setInput('txId', value)} /><TextField label="Rx location / identifier" value={link.inputs.rxId} onChange={(value) => setInput('rxId', value)} /></div></div>
        <div className="form-section"><h3>Signal and geometry</h3><div className="form-grid four"><NumberField label="Transmit power" value={link.inputs.transmitPowerDbm} unit="dBm" onChange={(value) => setInput('transmitPowerDbm', value)} help="Transmitter output before Tx loss" /><NumberField label="Operating frequency" value={link.inputs.frequencyGhz} unit="GHz" min={0.000001} onChange={(value) => setInput('frequencyGhz', value)} /><CommitField label="Tx-to-Rx 3D separation" value={link.inputs.distanceM} unit="m" help={pair ? 'Moves Tx along its bearing in the Link workspace' : undefined} onCommit={(value) => editInput('distanceM', value)} /><NumberField label="Fade margin target" value={link.inputs.fadeMarginTargetDb} unit="dB" min={0} onChange={(value) => setInput('fadeMarginTargetDb', value)} /></div></div>
        <div className="form-section"><h3>Antenna gain and losses</h3><div className="form-grid four"><NumberField label="Tx antenna gain" value={link.inputs.txGainDbi} unit="dBi" onChange={(value) => editInput('txGainDbi', value)} readOnly={Boolean(txGainNote)} help={txGainNote ?? 'Gain toward the receiver'} /><NumberField label="Rx antenna gain" value={link.inputs.rxGainDbi} unit="dBi" onChange={(value) => editInput('rxGainDbi', value)} readOnly={Boolean(rxGainNote)} help={rxGainNote ?? 'Gain toward the transmitter'} /><NumberField label="Tx cable & connector loss" value={link.inputs.txLossDb} unit="dB" min={0} onChange={(value) => setInput('txLossDb', value)} /><NumberField label="Rx cable & connector loss" value={link.inputs.rxLossDb} unit="dB" min={0} onChange={(value) => setInput('rxLossDb', value)} /><NumberField label="Polarization mismatch" value={link.inputs.polarizationLossDb} unit="dB" min={0} onChange={(value) => setInput('polarizationLossDb', value)} /><NumberField label="Obstruction / environment" value={link.inputs.obstructionLossDb} unit="dB" min={0} onChange={(value) => setInput('obstructionLossDb', value)} /><NumberField label={standalone?.source ? 'Other miscellaneous loss' : 'Other miscellaneous loss (manual)'} value={manualOtherLossDb} help={otherLossNote} unit="dB" min={0} onChange={(value) => setInput('otherLossDb', value)} /></div></div>
        <ReceiverSection link={link} details={details} settings={settings} setInput={setInput} updateSettings={updateSettings} updateNoiseFigure={updateNoiseFigure} />
        <CalculatorChannel link={link} channel={settings.channel} rejectionModel={state.map.rejectionModel} xpdDb={state.map.crossPolarDiscriminationDb} update={channel => updateSettings({ channel })} />
        <LimitsSection settings={settings} updateSettings={updateSettings} />
      </section>
      <aside className="results-column">
        <section className={`result-hero result-tone-${statusTone(result.status)}`}><p className="eyebrow">PREDICTED RECEIVED POWER</p><div className="power-value">{formatNumber(result.receivedPowerDbm, 2)} <span>dBm</span></div><p>{link.inputs.txId || 'Transmitter'} → {link.inputs.rxId || 'Receiver'}</p><ActivePathNotice pair={link.pair} source={profileSource} /></section>
        <p className="objective-summary wide-objective-summary">{summary}</p>
        <div className="verdict-rows">
          <div className="objective-verdict"><span>Objective</span><StatusBadge status={result.status} pending={waiting} /></div>
          <div><span>Interference</span><StatusBadge status={details.secondaryVerdict} pending={waiting} /></div>
        </div>
        <div className="metric-grid">
          <ReadoutTile label="Link margin" value={formatNumber(result.linkMarginDb)} unit="dB" note={`Target ${formatNumber(link.inputs.fadeMarginTargetDb)} dB`} />
          <ReadoutTile label="To protected limit" value={formatNumber(details.protectedHeadroomDb)} unit="dB"
            note={`${formatNumber(details.thresholdHeadroomDb)} dB to raw threshold`}
            tone={details.protectedHeadroomDb < 0 ? 'danger' : details.protectedHeadroomDb >= 0 ? 'good' : undefined} />
          <ReadoutTile label="SNR" value={formatNumber(details.snrDb)} unit="dB" note={`Noise ${formatNumber(details.noiseFloorDbm)} dBm`} />
          <ReadoutTile label="Boresight EIRP" value={formatNumber(details.eirp.dbm)} unit="dBm"
            note={eirpLimitStatus ? `${formatNumber(headroom ?? NaN)} dB headroom · ${eirpLimitStatus}` : `${formatLinearPower(details.eirp.w)} W`}
            tone={eirpLimitStatus === 'Over limit' ? 'danger' : undefined} />
          <ReadoutTile label="Free-space path loss" value={formatNumber(result.fsplDb)} unit="dB" note={`λ ${formatNumber(result.wavelengthM, 4)} m`} />
          <ReadoutTile label="Total system losses" value={formatNumber(result.totalLossDb)} unit="dB" note="See the Budget tab" />
        </div>
        {!elevationKnown && <div className="callout" role="status"><b>{waiting ? 'Elevation loading' : 'Elevation unavailable'}</b><p>{waiting ? 'Path data is loading automatically. Results will update when it arrives.' : 'Ground elevation is missing at an antenna or along the path. Switch off Use terrain elevation to calculate without it.'}</p></div>}
        <div className="copy-budget">
          <button type="button" className="ghost" disabled={copyStatus === 'copying'} onClick={copyBudget}>Copy link budget</button>
          <span role="status">{copyStatus === 'copied' ? 'Copied' : copyStatus === 'failed' ? 'Clipboard unavailable. Try again with clipboard access enabled.' : ''}</span>
        </div>
      </aside>
    </div>
    <CalculatorAnalysisPanel activeTab={analysisTab} onTabChange={setAnalysisTab} clearance={clearance} link={link} editInput={editInput} profileSource={profileSource} result={result} details={details} objective={objective} eirpLimitStatus={eirpLimitStatus} solveState={standalone ? { inputs: standalone.inputs, calculator: settings, map: state.map } : state} applyThreshold={value => editInput('interferenceThresholdDbm', value)} />
  </>);
}

function LinkSchematic({ inputs, objective, result, protectedLimitDbm, pending = false, standalone = false }: { inputs: LinkInputs; objective: LinkObjective; result: ReturnType<typeof calculateLink>; protectedLimitDbm: number; pending?: boolean; standalone?: boolean }) {
  const tone = statusTone(result.status);
  const received = result.receivedPowerDbm;
  const requiredReceiveLevelDbm = inputs.sensitivityDbm + inputs.fadeMarginTargetDb;
  const referenceValueDbm = objective === 'desired' ? requiredReceiveLevelDbm : inputs.interferenceThresholdDbm;
  const referenceLabel = objective === 'desired' ? 'Required level' : 'Interference';
  const referenceTitle = objective === 'desired'
    ? `Required receive level: sensitivity + ${inputs.fadeMarginTargetDb} dB fade margin`
    : `Interference threshold ${inputs.interferenceThresholdDbm} dBm`;
  const powerValues = [received, inputs.sensitivityDbm, referenceValueDbm, protectedLimitDbm].filter(Number.isFinite);
  const scaleMin = powerValues.length ? Math.floor(Math.min(...powerValues) - 10) : -120;
  const scaleMax = powerValues.length ? Math.ceil(Math.max(...powerValues) + 10) : 0;
  const powerPosition = (value: number) => Number.isFinite(value) && scaleMax > scaleMin
    ? Math.max(0, Math.min(100, ((value - scaleMin) / (scaleMax - scaleMin)) * 100))
    : 0;
  const rxPosition = powerPosition(received);
  const sensitivityPosition = powerPosition(inputs.sensitivityDbm);
  const referencePosition = powerPosition(referenceValueDbm);

  return (
    <section className={`panel link-schematic link-tone-${tone}`} aria-label="Dynamic transmitter to receiver link graphic">
      <div className="panel-heading schematic-heading">
        <div><p className="eyebrow">{standalone ? 'STANDALONE LINK VIEW' : 'LIVE LINK VIEW'}</p><h2>{inputs.scenarioName || 'Untitled scenario'}</h2></div>
        <div className="schematic-status"><span>{objective === 'desired' ? 'Desired communication' : 'Interference avoidance'}</span><StatusBadge status={result.status} pending={pending} /></div>
      </div>

      <div className="link-stage">
        <div className="radio-endpoint tx-endpoint">
          <div className="endpoint-icon"><Antenna size={32} strokeWidth={1.7} /><span className="antenna-pulse pulse-one" /><span className="antenna-pulse pulse-two" /></div>
          <span className="endpoint-role">TRANSMITTER</span>
          <strong>{inputs.txId || 'Tx'}</strong>
          <div className="endpoint-stats"><span><b>{formatNumber(inputs.transmitPowerDbm)}</b> dBm output</span><span><b>{formatNumber(inputs.txGainDbi)}</b> dBi gain</span></div>
          <div className="endpoint-loss">Cable & connector loss <b>{formatNumber(inputs.txLossDb)} dB</b></div>
        </div>

        <div className="propagation-path">
          <div className="distance-readout"><span>Tx-to-Rx distance</span><strong>{formatNumber(inputs.distanceM, inputs.distanceM < 100 ? 1 : 0)} m</strong></div>
          <div className="signal-lane">
            <span className="beam-cone beam-from-tx" />
            <span className="signal-line" />
            <span className="signal-packet packet-one" />
            <span className="signal-packet packet-two" />
            <span className="signal-packet packet-three" />
            <span className="beam-cone beam-into-rx" />
          </div>
          <div className="path-summary"><span>FSPL <b>{formatNumber(result.fsplDb)} dB</b></span><span>Frequency <b>{formatNumber(inputs.frequencyGhz, 3)} GHz</b></span><span>Total loss <b>{formatNumber(result.totalLossDb)} dB</b></span></div>
          <div className="path-losses"><span>Polarization <b>{formatNumber(inputs.polarizationLossDb)} dB</b></span><span>Environment <b>{formatNumber(inputs.obstructionLossDb)} dB</b></span><span>Other <b>{formatNumber(inputs.otherLossDb)} dB</b></span></div>
        </div>

        <div className="receiver-stack">
          <div className="radio-endpoint rx-endpoint">
            <div className="endpoint-icon"><Antenna size={32} strokeWidth={1.7} /></div>
            <span className="endpoint-role">RECEIVER</span>
            <strong>{inputs.rxId || 'Rx'}</strong>
            <div className="endpoint-stats"><span><b>{formatNumber(result.receivedPowerDbm)}</b> dBm received</span><span><b>{formatNumber(inputs.rxGainDbi)}</b> dBi gain</span></div>
            <div className="endpoint-loss">Cable & connector loss <b>{formatNumber(inputs.rxLossDb)} dB</b></div>
          </div>
          <div className="power-meter">
            <div className="meter-title"><span>Rx power meter</span><b>{formatNumber(result.receivedPowerDbm)} dBm</b></div>
            <div className="meter-track">
              <span className="meter-fill" style={{ width: `${rxPosition}%` }} />
              <span className="meter-needle" style={{ left: `${rxPosition}%` }} />
              <span className="meter-marker sensitivity-marker" style={{ left: `${sensitivityPosition}%` }} title={`Sensitivity ${inputs.sensitivityDbm} dBm`} />
              <span className={`meter-marker ${objective === 'desired' ? 'required-marker' : 'threshold-marker'}`} style={{ left: `${referencePosition}%` }} title={referenceTitle} />
              {Number.isFinite(protectedLimitDbm) && <span className="meter-marker protected-marker" style={{ left: `${powerPosition(protectedLimitDbm)}%` }} title={`Protected limit ${formatNumber(protectedLimitDbm)} dBm`} />}
            </div>
            <div className="meter-scale"><span>{scaleMin} dBm</span><span>{scaleMax} dBm</span></div>
            <div className="threshold-key"><span className="sensitivity-key">Sensitivity <b>{formatNumber(inputs.sensitivityDbm)} dBm</b></span><span className={objective === 'desired' ? 'required-key' : 'threshold-key-item'} title={referenceTitle}>{referenceLabel} <b>{formatNumber(referenceValueDbm)} dBm</b></span><span className="protected-key">Protected limit <b>{formatNumber(protectedLimitDbm)} dBm</b></span></div>
          </div>
        </div>
      </div>
    </section>
  );
}

function useSweepInputs(inputs: LinkInputs, sweptGain?: 'tx' | 'rx') {
  const {
    transmitPowerDbm, frequencyGhz, txLossDb, rxLossDb, polarizationLossDb, obstructionLossDb, otherLossDb,
    sensitivityDbm, interferenceThresholdDbm, fadeMarginTargetDb,
  } = inputs;
  const txGainDbi = sweptGain === 'tx' ? 0 : inputs.txGainDbi;
  const rxGainDbi = sweptGain === 'rx' ? 0 : inputs.rxGainDbi;
  return useMemo(() => ({
    transmitPowerDbm, frequencyGhz, txGainDbi, rxGainDbi, txLossDb, rxLossDb, polarizationLossDb, obstructionLossDb,
    otherLossDb, sensitivityDbm, interferenceThresholdDbm, fadeMarginTargetDb,
  }), [transmitPowerDbm, frequencyGhz, txGainDbi, rxGainDbi, txLossDb, rxLossDb, polarizationLossDb, obstructionLossDb,
    otherLossDb, sensitivityDbm, interferenceThresholdDbm, fadeMarginTargetDb]);
}

type SweepViewProps = {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  protectedLimitDbm?: number;
};

function sweepReferences(inputs: LinkInputs, pointCount: number, protectedLimitDbm?: number) {
  const levels = [
    { label: 'Receiver sensitivity', levelDbm: inputs.sensitivityDbm, borderColor: '#b5a1ff', borderDash: [2, 4] },
    { label: 'Required level', levelDbm: inputs.sensitivityDbm + inputs.fadeMarginTargetDb, borderColor: '#d7ddee', borderDash: [10, 5] },
    { label: 'Interference threshold', levelDbm: inputs.interferenceThresholdDbm, borderColor: '#ff6b6b', borderDash: [5, 5] },
  ];
  if (protectedLimitDbm !== undefined) {
    levels.push({ label: 'Protected limit', levelDbm: protectedLimitDbm, borderColor: '#f38bd7', borderDash: [9, 4, 2, 4] });
  }
  return {
    datasets: levels.map(({ levelDbm, ...style }) => ({
      ...style, data: Array<number>(pointCount).fill(levelDbm), pointRadius: 0, borderWidth: 1.5,
    })),
    headers: levels.map(({ label }) => `${label} (dBm)`),
    cells: levels.map(({ levelDbm }) => formatNumber(levelDbm)),
  };
}

function DistanceView({ state, setState, protectedLimitDbm }: SweepViewProps) {
  const inputs = useSweepInputs(state.inputs);
  const { distanceSweep: settings } = state;
  const points = useMemo(() => distanceSweep(inputs, settings), [inputs, settings]);
  const references = sweepReferences(state.inputs, points.length, protectedLimitDbm);
  const setSetting = (key: keyof AppState['distanceSweep'], value: number) => setState((current) => ({ ...current, distanceSweep: { ...current.distanceSweep, [key]: value } }));
  const data = { labels: points.map((p) => p.distanceM), datasets: [
    { label: 'Received power', data: points.map((p) => p.receivedPowerDbm), borderColor: '#ffb347', backgroundColor: 'rgba(255,179,71,.10)', fill: true, tension: .2, pointRadius: 0, borderWidth: 2.5 },
    ...references.datasets,
  ] };
  return <SweepLayout title={`${state.inputs.scenarioName} · Power vs distance`} description="Sweep Tx-to-Rx separation while all other calculator inputs remain fixed." controls={<><NumberField label="Minimum distance" unit="m" min={0.000001} value={state.distanceSweep.minDistanceM} onChange={(v) => setSetting('minDistanceM', v)} /><NumberField label="Maximum distance" unit="m" min={0.000001} value={state.distanceSweep.maxDistanceM} onChange={(v) => setSetting('maxDistanceM', v)} /><NumberField label="Distance step" unit="m" min={0.000001} value={state.distanceSweep.stepM} onChange={(v) => setSetting('stepM', v)} /><div className="point-count"><span>Calculated points</span><strong>{points.length}</strong><small>Maximum 1,000</small></div></>} chart={<SweepChart data={data} xTitle="Distance (m)" />} table={<SimpleSweepTable headers={['Distance (m)', 'Received power (dBm)', ...references.headers]} rows={points.slice(0, 20).map((p) => [formatNumber(p.distanceM), formatNumber(p.receivedPowerDbm), ...references.cells])} total={points.length} />} />;
}

function GainView({ state, setState, protectedLimitDbm }: SweepViewProps) {
  const { gainSweep: settings } = state;
  const inputs = useSweepInputs(state.inputs, settings.gainToSweep);
  const points = useMemo(() => gainSweep(inputs, settings), [inputs, settings]);
  const references = sweepReferences(state.inputs, points.length, protectedLimitDbm);
  const setSetting = <K extends keyof AppState['gainSweep']>(key: K, value: AppState['gainSweep'][K]) => setState((current) => ({ ...current, gainSweep: { ...current.gainSweep, [key]: value } }));
  const colors = ['#ffb347', '#72b7ff', '#34d399'];
  const dashes = [[], [14, 5], [4, 3, 1, 3]];
  const curves = settings.distancesM.map((distance, curve) => ({
    label: `Curve ${curve + 1} · ${distance} m`, data: points.map((p) => p.receivedPowerDbm[curve]),
    borderColor: colors[curve], borderDash: dashes[curve], pointRadius: 0, borderWidth: 2.3, tension: .15,
  }));
  const data = { labels: points.map((p) => p.gainDbi), datasets: [...curves, ...references.datasets] };
  return <SweepLayout title={`Power vs ${state.gainSweep.gainToSweep === 'tx' ? 'Tx' : 'Rx'} antenna gain`} description="Compare three distances while sweeping either transmit or receive antenna gain." controls={<><label className="field"><span>Gain to sweep</span><select value={state.gainSweep.gainToSweep} onChange={(e) => setSetting('gainToSweep', e.target.value as 'tx' | 'rx')}><option value="tx">Tx antenna gain</option><option value="rx">Rx antenna gain</option></select></label><NumberField label="Minimum gain" unit="dBi" value={state.gainSweep.minGainDbi} onChange={(v) => setSetting('minGainDbi', v)} /><NumberField label="Maximum gain" unit="dBi" value={state.gainSweep.maxGainDbi} onChange={(v) => setSetting('maxGainDbi', v)} /><NumberField label="Gain step" unit="dB" min={0.000001} value={state.gainSweep.stepDb} onChange={(v) => setSetting('stepDb', v)} /><div className="distance-controls"><span>Comparison distances</span>{state.gainSweep.distancesM.map((distance, index) => <NumberField key={index} label={`Curve ${index + 1}`} unit="m" min={0.000001} value={distance} onChange={(value) => { const distances = [...state.gainSweep.distancesM] as [number, number, number]; distances[index] = value; setSetting('distancesM', distances); }} />)}</div><div className="point-count"><span>Calculated points</span><strong>{points.length}</strong><small>Maximum 301</small></div></>} chart={<SweepChart data={data} xTitle="Swept gain (dBi)" />} table={<SimpleSweepTable headers={['Gain (dBi)', ...curves.map(({ label }) => label), ...references.headers]} rows={points.map((p) => [formatNumber(p.gainDbi), ...p.receivedPowerDbm.map((v) => formatNumber(v)), ...references.cells])} total={points.length} />} />;
}

function SweepLayout({ title, description, controls, chart, table }: { title: string; description: string; controls: React.ReactNode; chart: React.ReactNode; table: React.ReactNode }) {
  return <div className="sweep-grid"><section className="panel sweep-controls"><p className="eyebrow">SWEEP SETTINGS</p><h2>{title}</h2><p className="muted">{description}</p><div className="control-stack">{controls}</div></section><section className="panel chart-panel"><div className="chart-wrap"><Suspense fallback={<p className="muted">Loading chart…</p>}>{chart}</Suspense></div></section><section className="panel table-panel">{table}</section></div>;
}

function SimpleSweepTable({ headers, rows, total }: { headers: string[]; rows: string[][]; total: number }) {
  return <><div className="panel-heading"><div><p className="eyebrow">DATA PREVIEW</p><h3>{rows.length < total ? `First ${rows.length} of ${total}` : `All ${total}`} points</h3></div></div><div className="table-scroll"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div></>;
}

const PLACEMENT_FIELDS = [
  ['distanceM', 'Distance (m)'],
  ['txGainDbi', 'Tx gain (dBi)'],
  ['rxGainDbi', 'Rx gain (dBi)'],
  ['txLossDb', 'Tx loss (dB)'],
  ['rxLossDb', 'Rx loss (dB)'],
  ['polarizationLossDb', 'Polarization loss (dB)'],
  ['obstructionLossDb', 'Obstruction loss (dB)'],
  ['otherLossDb', 'Other loss (dB)'],
] as const;
const PLACEMENT_RANK_LABEL = 'Received-power rank (1 = strongest)';

function PlacementView({ state, setState, objective }: { state: AppState; objective: LinkObjective; setState: React.Dispatch<React.SetStateAction<AppState>> }) {
  const [sortByRank, setSortByRank] = usePref('sortPlacementsByRank', false, isBoolean);
  const [editingOrder, setEditingOrder] = useState<Map<string, number> | null>(null);
  const rows = useMemo(() => calculatePlacements(state.inputs, state.placements, objective), [state.inputs, state.placements, objective]);
  const visibleRows = sortByRank ? [...rows].sort((a, b) => editingOrder
    ? (editingOrder.get(a.id) ?? rows.length) - (editingOrder.get(b.id) ?? rows.length)
    : (a.rank || rows.length + 1) - (b.rank || rows.length + 1)) : rows;
  const update = (id: string, key: keyof PlacementScenario, value: string | number) => setState((current) => ({ ...current, placements: current.placements.map((row) => row.id === id ? { ...row, [key]: value } : row) }));
  return (
    <section className="panel placement-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PLACEMENT COMPARISON</p>
          <h2>Compare candidate sites</h2>
          <p className="muted">Uses the calculator's transmit power, frequency, thresholds, fade target, and <b>{objective === 'desired' ? 'desired communication' : 'interference avoidance'}</b> objective. Each row supplies its own gains, distance, and losses.</p>
        </div>
        <span className="version-chip">{rows.length} SCENARIOS</span>
      </div>
      <Toggle label="Sort by received-power rank" checked={sortByRank} onChange={setSortByRank} />
      <div className="table-scroll placement-scroll" tabIndex={0} role="region" aria-label="Placement comparison">
        <table className="placement-table">
          <caption>{PLACEMENT_RANK_LABEL}</caption>
          <thead>
            <tr>
              <th scope="col" className="placement-rank" title={PLACEMENT_RANK_LABEL}>Rank</th>
              <th scope="col" className="placement-scenario">Scenario</th>
              {PLACEMENT_FIELDS.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
              <th scope="col">Total loss</th><th scope="col">Power (dBm)</th><th scope="col">Link margin</th>
              <th scope="col" className="placement-interference-margin">Interference margin</th><th scope="col">Status</th>
            </tr>
          </thead>
          {/* Keep tab order stable while the user moves between fields. Ranks still update live. */}
          <tbody onFocus={() => {
            if (sortByRank) setEditingOrder(current => current ?? new Map(visibleRows.map((row, index) => [row.id, index])));
          }} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setEditingOrder(null);
          }}>
            {visibleRows.map(row => (
              <tr key={row.id}>
                <td className="placement-rank"><span className="rank">{row.rank || '—'}</span></td>
                <td className="placement-scenario"><textarea rows={2} aria-label={`Scenario name for ${row.name}`} value={row.name}
                  onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                  onChange={e => update(row.id, 'name', e.target.value.replace(/[\r\n]+/g, ' '))} /></td>
                {PLACEMENT_FIELDS.map(([key, label]) => <td key={key}><input aria-label={`${label} for ${row.name}`} type="number" value={row[key]} onChange={e => update(row.id, key, Number(e.target.value))} /></td>)}
                <td>{formatNumber(row.totalLossDb)}</td>
                <td className="emphasis">{formatNumber(row.receivedPowerDbm)}</td>
                <td>{formatNumber(row.linkMarginDb)}</td>
                <td>{formatNumber(row.interferenceMarginDb)}</td>
                <td><StatusBadge status={row.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const GLOSSARY = [
  ['dBm', 'dBm measures power on a logarithmic scale referenced to one milliwatt.', '0 dBm is 1 mW, and 10 dBm is 10 mW.'],
  ['dBi', 'dBi measures how much an antenna concentrates power in a direction compared with an ideal antenna that radiates equally in all directions.', 'A gain of 3 dBi means about twice the power in that direction.'],
  ['EIRP', 'Equivalent isotropically radiated power is the power an antenna radiating equally in every direction would need to match the transmitter’s strength in one chosen direction.', '20 dBm of transmit power, 2 dB of cable loss and 8 dBi of gain give 26 dBm EIRP.'],
  ['FSPL', 'Free-space path loss is how much a radio signal weakens as it spreads out with no obstacles.', 'A 2.4 GHz signal loses about 80 dB over 100 m in free space.'],
  ['Receiver sensitivity', 'Receiver sensitivity is the weakest signal the receiver can reliably decode under its specified conditions.', 'With sensitivity of −90 dBm, a signal at −95 dBm is 5 dB too weak.'],
  ['Fade margin', 'The fade margin target is the extra signal strength you allow for drops in received power.', 'With sensitivity of −90 dBm and a 10 dB fade margin target, aim to receive at least −80 dBm.'],
  ['Link margin', 'Link margin is how far the predicted received power is above or below receiver sensitivity.', 'Receiving −78 dBm with sensitivity of −90 dBm gives a 12 dB link margin.'],
  ['Interference threshold', 'The interference threshold is the received power at which the app flags possible interference.', 'An interferer received at −85 dBm crosses a threshold of −90 dBm.'],
  ['Protected limit / protection margin', 'The protected limit is the interference threshold lowered by the protection margin to leave room for uncertainty.', 'A −90 dBm threshold and a 6 dB protection margin give a protected limit of −96 dBm.'],
  ['I/N', 'Interference-to-noise ratio compares unwanted received power with the receiver’s noise floor.', 'With a noise floor of −100 dBm, an I/N target of −6 dB gives a threshold of −106 dBm.'],
  ['C/I', 'Carrier-to-interference ratio compares the power of the desired signal with the power of the interference.', 'A desired signal at −75 dBm and interference at −95 dBm give a C/I of 20 dB.'],
  ['ACR', 'Adjacent channel rejection is how much a receiver reduces unwanted power from a neighboring channel.', 'With 30 dB of rejection, a neighboring signal at −60 dBm contributes −90 dBm of interference.'],
  ['XPD', 'Cross-polar discrimination is how much an antenna rejects a signal polarized at right angles to the one it is designed to receive.', 'With 20 dB of XPD, a horizontally polarized signal that would otherwise arrive at −70 dBm contributes −90 dBm to a vertically polarized receiver.'],
  ['Aggregate vs worst-single interference', 'Aggregate interference adds the powers of all interferers, while worst-single interference uses the strongest one.', 'Two interferers at −100 dBm each give about −97 dBm in aggregate and −100 dBm in worst-single mode.'],
] as const;

function GuideGlossary() {
  return <section className="panel guide-glossary" id="glossary" aria-labelledby="glossary-heading" tabIndex={-1}>
    <h3 id="glossary-heading">Glossary</h3>
    <dl>{GLOSSARY.map(([term, definition, example]) => <div key={term}>
      <dt>{term}</dt><dd>{definition}</dd><dd>{example}</dd>
    </div>)}</dl>
  </section>;
}

function GuideView() {
  return <div className="guide-grid"><section className="panel guide-hero"><p className="eyebrow">WEB {pkg.version} · VERSION 3 MODEL</p><h2>How the calculator works</h2><p><a className="glossary-link" href="#glossary">New to RF? Start with the glossary</a></p><p>The app estimates how strong a radio signal will be at a receiver, and whether other transmitters will interfere with it. The Calculator reproduces the Version 3 workbook: a free-space link budget, a distance sweep, a Tx or Rx gain sweep and a placement comparison. The Link workspace is a map of Singapore with terrain and buildings. Place up to twelve transmitters and receivers on it, see where terrain and buildings block each transmitter&apos;s coverage, check each receiver&apos;s desired links and interference, and find where a transmitter can safely move. The Antennas tab adds directional antennas and points each sensor at a bearing or at another sensor. Everything runs in your browser.</p><a className="primary-button" href={WORKBOOK_URL}><FileDown size={18} /> Download the source workbook</a></section><GuideGlossary /><section className="panel"><h3>Core equations</h3><div className="formula"><span>Free-space path loss</span><code>32.44 + 20 log₁₀(f MHz) + 20 log₁₀(d km)</code></div><div className="formula"><span>Received power</span><code>Pᵣ = Pₜ + Gₜ + Gᵣ − FSPL − total losses</code></div><div className="formula"><span>Link margin</span><code>Pᵣ − receiver sensitivity</code></div><div className="formula"><span>Interference margin</span><code>interference threshold − Pᵣ</code></div></section><section className="panel"><h3>Objective-based interpretation</h3><ul className="guide-list"><li><b>Desired communication:</b> acceptable when received power is above sensitivity by at least the fade target; the receiver meter shows sensitivity and the required receive level (sensitivity + fade-margin target).</li><li><b>Interference avoidance:</b> possible interference when predicted power meets or exceeds the screening threshold; the receiver meter shows sensitivity, the interference threshold and the protected limit.</li><li>The objective selects the primary status and meter reference. The separate interference verdict reports Marginal interference above the protected limit and below the raw threshold.</li></ul></section><section className="panel"><h3>Calculator layout</h3><p className="muted">Model inputs hold every value you can set, including the receiver&apos;s protection margin, bandwidth and noise figure, Channel and polarization, and the optional EIRP limit (linked mode uses the scenario limit under Link settings; standalone uses its own limit). Standalone saves its own inputs. Pull from workspace copies a snapshot of the active pair, and Push to workspace previews sensor changes for confirmation. In Linked to workspace mode, edits apply live and map-owned settings appear read-only. The results rail beside the inputs stays in view and shows the objective status and the interference verdict (Marginal interference is above the protected limit and below the raw threshold), with link margin, headroom to the protected limit, SNR, boresight EIRP, free-space path loss and total losses. Copy link budget copies a plain-text budget. Below, the Analysis panel has five tabs and remembers the last one on this device: Budget (each step of the link budget against the required level or protected limit, and the named loss breakdown), Solve (range, Tx power or gain for a target receive level; linked range recalculates path losses along the current bearing, while manual range, power and gain hold other losses fixed), Clearance (the 60% first Fresnel rule, from a manual obstruction or the active map path profile), Sensitivity (how each input changes objective headroom) and Power &amp; noise (dBm, mW and W, thermal noise, and a threshold from I/N that you can apply). The operating frequency drives free-space path loss; channel centres are used for rejection.</p></section><section className="panel"><h3>Engineering limits</h3><p className="muted">Friis assumes free-space propagation and gains in the direction of the other antenna. The Calculator includes the active pair&apos;s antenna pattern loss in the derived Other loss, using both antenna elevations for the vertical pattern. The Calculator itself does not calculate side-lobe coupling, multipath, rain fade, duty cycle, measured receiver noise, or aggregate interference. The Link workspace applies sector patterns to each pair, the coverage map and the Interference and Placement layers, but not side lobes. Add those effects as justified losses or use a dedicated propagation study.</p></section><section className="panel"><h3>Link workspace: Singapore map</h3><ul className="guide-list"><li><b>Sensors:</b> place up to twelve on the map with + Sensor. Each one is a transmitter or a receiver; switch with the TX/RX toggle. Drag a sensor, nudge it with the arrow keys (Shift for 10 m), or type its latitude and longitude.</li><li><b>Objectives per receiver:</b> each receiver has a set of desired transmitters: Auto (the nearest) unless you tick one or more. Those links are judged for desired communication; every other transmitter it hears is judged for interference.</li><li><b>Antennas:</b> the Antennas tab holds a library of up to twenty-four models. Omni (the built-in default) uses each sensor&apos;s own Gain. A sector model sets its own gain, horizontal and vertical 3 dB beamwidths and front-to-back ratio. Its pattern loss applies to every pair in which a sensor on it is the transmitter or the receiver, to the coverage map (which assumes the receiver points at the transmitter), and to the Interference and Placement layers. Each sensor has an azimuth, a downtilt and an optional Aim at that keeps it pointing at another sensor. Aim at turns the azimuth only; Tilt toward target (map card or Pointing table) sets the downtilt once from both antenna heights. On the map, a directional sensor shows a beam wedge; drag its handle or press [ and ] to rotate it.</li><li><b>Custom antenna models:</b> a Custom model is defined by point tables instead of beamwidths: a horizontal cut (bearing from boresight, clockwise, so left and right can differ) and a vertical cut (elevation, positive up), each a list of angle and loss pairs in dB. Edit the numbers in the table, paste values, or drag a handle on the polar plot (loss only; arrow keys nudge a focused handle, Shift for finer steps). Symmetric mirrors horizontal edits about boresight. New model offers a blank sector or an editable copy of a preset: generic, illustrative shapes (sector, panel, Yagi, patch, grid dish, collinear omni), so replace them with manufacturer data. Import file reads a model JSON file or an MSI/Planet pattern file (.msi, .pln, .ant, .txt); Export model and Export library save JSON. The 3 dB beamwidths of a Custom model are measured from its tables. Patterns are two separate cuts combined as the sum of their losses, capped at the front-to-back value, so they are not a full 3-D pattern.</li><li><b>Propagation model:</b> Terrain diffraction (default for new scenarios) adds an ITU-R P.526 Bullington knife-edge loss over the ground profile between each pair, with a 4/3 effective Earth radius; the result is frequency dependent and is added to Other loss. Free space ignores terrain and reproduces web 1.5.0 results.</li><li><b>Objectives:</b> the workspace default (Desired or Avoidance) applies to every receiver unless it has its own override. An avoidance receiver has no desired links; its Rx meter shows the displayed pair against the interference threshold.</li><li><b>Coverage map:</b> select a transmitter (or a receiver, to see its strongest desired transmitter) to draw a radial coverage map where a receiver with the linked receiver&apos;s settings would get an acceptable or weak link, or reach its interference threshold. Terrain shadows it; grey hatching marks unknown ground. In Free space, dashed rings show the reference ranges. With Terrain diffraction, choose Gradient (continuous received power) or Bands (acceptable, weak, interference) in the legend. Show all bands displays both objectives.</li><li><b>Coverage layers:</b> the tabs switch between Range, Interference (total interference power at the reference receiver; a level exactly at the protected limit counts as safe) and Placement (where the selected transmitter can safely be moved: a Recommended cell also meets each served receiver’s C/I requirement, and none is Recommended while the transmitter is over the EIRP limit).</li><li><b>Link budget drawer:</b> every Calculator input, result and one Rx meter bar per desired transmitter (strongest first) with a Showing link from selector (for an avoidance receiver it lists every interferer, strongest first), plus a path profile (ground, Earth bulge, direct ray, 60 % first Fresnel zone). Drag its top edge to resize it (double-click to reset), or use Expand to fill the workspace.</li><li><b>Full screen:</b> the Full screen button in the map toolbar gives the workspace the whole screen, with every card; press F or Esc to toggle it.</li><li><b>Map view:</b> the map fits all sensors when the workspace first opens and after an Import or Reset, and keeps your view when you switch tabs; Fit all sensors in the toolbar does the same at any time.</li><li><b>Map:</b> OneMap street map, or Plain terrain (terrain shading only, no road or transit labels). Each desired link shows its distance at its midpoint.</li><li><b>View preferences</b> (coverage style, basemap, Show all bands, hidden panels, drawer size) are remembered on this device; they are not part of a scenario file.</li><li><b>Animation:</b> packets on desired links travel faster at higher frequencies, and stop under reduced motion.</li><li><b>Elevation:</b> antenna elevation = ground elevation + height above ground, from ALOS AW3D30 v4 (about 30 m resolution, a surface model that partly includes buildings and trees). Switch off Use terrain elevation to compare with flat ground.</li><li><b>Shared settings:</b> operating frequency defaults to the shared setting under Link settings, with per-sensor overrides. The manual polarization, environment and Other losses are shared.</li><li><b>Calculator, sweeps and placements</b> use the standalone inputs by default. In Linked to workspace mode they use the active link: the selected receiver and its strongest desired transmitter (for an avoidance receiver, its strongest interferer), or the one chosen in the Link budget drawer. The Calculator judges a map link by its role in the workspace: desired links as Desired communication, interferers as Interference avoidance, with the same verdict as the drawer. Changing the Calculator objective also changes it on that receiver in the workspace.</li><li><b>Buildings:</b> the Buildings switch (terrain diffraction only) adds building heights to the ground profile along every path and coverage ray. A sensor on a building is on its roof unless set to street level, where its own building is ignored. Heights come from OpenStreetMap through Overture Maps and the NUS HDB model, with class defaults (2 storeys for houses, 4 otherwise) where none is known; the map shades footprints by height, fainter for defaults.</li><li><b>Limits:</b> diffraction uses one Bullington equivalent edge per path and no clutter, foliage, building penetration, reflection, rain or multipath, and is not a substitute for a propagation study. If elevation tiles are missing the pair is flagged unknown rather than shown as a confident link. The map needs an internet connection. Map ©OneMap Singapore ODL v1.0; elevation ©JAXA, ALOS World 3D-30m (AW3D30); buildings © OpenStreetMap contributors, Overture Maps Foundation (ODbL).</li></ul></section><section className="panel"><h3>Scenario files</h3><p className="muted">Changes auto-save only on this device, including antenna positions and terrain settings. Scenarios from web 1.5.0 and earlier open with the terrain model; 1.4.0 and earlier open as two map sensors with terrain elevation off, so their results are unchanged. Switch Model to Free space to reproduce 1.5.0 numbers. A 1.6.0 receiver&apos;s intended transmitter becomes a one-item desired list. Export a JSON scenario to move it to another browser or keep a reviewed snapshot; importing replaces the current browser state.</p></section></div>;
}

export default App;
