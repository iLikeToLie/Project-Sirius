import { Children, isValidElement, type ComponentProps, type MemoExoticComponent, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Chart, type LegendItem } from 'chart.js';
import maplibregl from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App, { CalculatorView } from './App';
import { freshDefaultState } from './data/defaults';
import { activeLinkDetails, applyInputEdit, type LinkPin } from './lib/activeLink';
import { newSectorModel } from './lib/antenna';
import { withBuildings } from './lib/buildings';
import { computeCoverage } from './lib/coverage';
import type { GroundAt } from './lib/elevation';
import { offsetLatLon, SG_REFERENCE } from './lib/geo';
import { calculateLink, formatNumber } from './lib/rf';
import { calculatorDetails } from './lib/calculatorExtras';
import { CalculatorAnalysisPanel } from './components/calculator/CalculatorAnalysisPanel';
import { RejectionMaskEditor } from './components/RejectionMaskEditor';
import { LimitsSection } from './components/calculator/CalculatorInputs';
import { SolveTarget } from './components/calculator/CalculatorAnalysis';
import { assessAll, PLACEMENT } from './lib/interference';
import { SelectedSensorCard } from './components/map/SelectedSensorCard';
import { LinkBudgetDrawer } from './components/map/LinkBudgetDrawer';
import { MapWorkspace } from './components/map/MapWorkspace';
import { SensorMap, type MapView } from './components/map/SensorMap';
import { useBuildingTiles } from './components/map/useBuildingTiles';
import { useElevationTiles } from './components/map/useElevationTiles';
import { SensorChannel } from './components/map/SensorChannel';
import { CoverageLegend } from './components/map/CoverageLegend';
import { SensorListCard } from './components/map/SensorListCard';
import { LinkSettingsCard } from './components/map/LinkSettingsCard';
import { CommitField, Toggle } from './components/ui';
import { AntennasTab } from './components/AntennasTab';
import { TiltTowardTarget } from './components/TiltTowardTarget';
import { evaluatePairs } from './lib/sensors';
import type { AppState } from './types';
import SweepChart from './components/SweepChart';
import type { FieldRequest } from './workers/fieldWorker';

const { readFileSync } = await vi.importActual<{ readFileSync: (path: URL, encoding: 'utf8') => string }>('node:fs');
const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

const { sweepView, fieldHooks } = vi.hoisted(() => ({
  sweepView: { current: 'calculator' },
  fieldHooks: { current: null as null | {
    useState: typeof import('react').useState;
    useEffect: typeof import('react').useEffect;
    useRef: typeof import('react').useRef;
  } },
}));
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useMemo: (factory: () => unknown, deps: readonly unknown[]) => fieldHooks.current ? factory() : react.useMemo(factory, deps),
    useState: (initial: unknown) => (fieldHooks.current?.useState ?? react.useState)(initial === 'calculator' ? sweepView.current : initial),
    useEffect: (...args: Parameters<typeof react.useEffect>) => (fieldHooks.current?.useEffect ?? react.useEffect)(...args),
    useLayoutEffect: (...args: Parameters<typeof react.useLayoutEffect>) => (fieldHooks.current?.useEffect ?? react.useLayoutEffect)(...args),
    useRef: (initial: unknown) => (fieldHooks.current?.useRef ?? react.useRef)(initial),
  };
});

const flat: GroundAt = () => 0;
const noop = () => undefined;
const renderCalculator = (state: AppState, groundAt = flat, profileSource?: ComponentProps<typeof CalculatorView>['profileSource']) => {
  const link = activeLinkDetails(state, groundAt);
  return renderToStaticMarkup(<CalculatorView profileSource={profileSource} state={state} link={link} result={calculateLink(link.inputs, state.linkObjective)} objective={state.linkObjective} setObjective={noop} setState={noop} setInput={noop} editInput={noop} />);
};

function findElement<P>(tree: ReactNode, matches: (element: ReactElement<P>) => boolean): ReactElement<P> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<P & { children?: ReactNode }>(child)) continue;
    if (matches(child)) return child;
    const found = findElement(child.props.children, matches);
    if (found) return found;
  }
}

// Exercise React handlers in Vitest's Node environment.
function renderWithState(render: () => ReactNode, runEffects = true, beforeEffects?: (tree: ReactNode) => void) {
  const slots: unknown[] = [];
  let index = 0;
  let changed = false;
  let effects: (() => void)[] = [];
  const hooks: NonNullable<typeof fieldHooks.current> = {
    useState(initial?: unknown) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
      return [slots[slot], (value: unknown) => {
        const next = typeof value === 'function' ? value(slots[slot]) : value;
        changed ||= !Object.is(slots[slot], next);
        slots[slot] = next;
      }] as never;
    },
    useRef(initial: unknown) {
      const slot = index++;
      return (slots[slot] ??= { current: initial }) as never;
    },
    useEffect(effect, deps) {
      const slot = index++;
      const previous = slots[slot] as typeof deps;
      if (!deps || !previous || deps.some((value, i) => !Object.is(value, previous[i]))) {
        effects.push(effect);
        slots[slot] = deps;
      }
    },
  };
  return () => {
    let tree: ReactNode;
    do {
      changed = false;
      effects = [];
      index = 0;
      fieldHooks.current = hooks;
      try {
        tree = render();
      } finally {
        fieldHooks.current = null;
      }
      beforeEffects?.(tree);
      if (runEffects) effects.forEach(effect => effect());
    } while (changed);
    return tree;
  };
}

function renderInput(render: () => ReactNode) {
  const tree = renderWithState(render);
  const input = () => findElement<ComponentProps<'input'>>(tree(), element => element.type === 'input')!.props;
  return {
    value: () => input().value,
    invalid: () => input()['aria-invalid'],
    focus: () => input().onFocus!({} as never),
    blur: () => input().onBlur!({} as never),
    type: (value: string) => input().onChange!({ target: { value } } as never),
    key: (key: string) => input().onKeyDown!({ key, preventDefault: noop } as never),
  };
}

const commitField = (tree: ReactNode, label: string) =>
  findElement<ComponentProps<typeof CommitField>>(tree, element => element.type === CommitField && element.props.label === label)!.props;

const sensorCard = (state: AppState, sensor = state.map.sensors[0], onChange = vi.fn<ComponentProps<typeof SelectedSensorCard>['onChange']>()) =>
  SelectedSensorCard({
    sensor, map: state.map, defaultFrequencyGhz: state.inputs.frequencyGhz, pairs: [], assessments: new Map(),
    groundAt: flat, zoneInfo: null, onChange, onRoleChange: noop, onZonesFor: noop,
  });

describe('scenario safeguards', () => {
  afterEach(() => vi.unstubAllGlobals());

  const button = (tree: ReactNode, label: string) =>
    findElement<ComponentProps<'button'>>(tree, element => element.type === 'button' && element.props['aria-label'] === label)!.props;
  const click = (tree: ReactNode, label: string) => button(tree, label).onClick!({} as never);

  const setup = () => {
    const initial = freshDefaultState();
    initial.inputs.scenarioName = 'Current scenario';
    const [tx, rx] = initial.map.sensors;
    initial.map.selectedId = rx.id;
    const pin: LinkPin = { txId: tx.id, rxId: rx.id, scope: 'pair' };
    const confirm = vi.fn(() => false);
    const alert = vi.fn();
    vi.stubGlobal('window', { confirm, alert });
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(initial) });
    let tree: ReactNode;
    function Probe() {
      tree = App();
      return null;
    }
    const render = renderWithState(() => {
      renderToStaticMarkup(<Probe />);
      return tree;
    }, false);
    const workspace = () => findElement<ComponentProps<typeof MapWorkspace>>(render(), element => 'setPin' in element.props)!.props;
    click(render(), 'Link workspace');
    workspace().setPin(pin);
    const importFile = async (contents: string) => {
      const input = findElement<ComponentProps<'input'>>(render(), element => element.type === 'input' && element.props.type === 'file')!.props;
      const file = { name: 'replacement.json', text: async () => contents };
      input.onChange!({ target: { files: [file] }, currentTarget: { value: file.name } } as never);
      await Promise.resolve();
    };
    return { render, workspace, importFile, confirm, alert, pin };
  };

  it('explains what reset clears, preserves state and pin on cancel, and clears the pin on reset', () => {
    const { render, workspace, confirm, pin } = setup();
    const current = workspace().state;
    click(render(), 'Reset to defaults');
    expect(confirm).toHaveBeenCalledWith('Reset everything to defaults? This clears Calculator inputs, placement rows, all map sensors and antenna models. To keep them, cancel and export first.');
    expect(workspace().state).toBe(current);
    expect(workspace().pin).toEqual(pin);
    expect(workspace().replacement).toBe(0);
    confirm.mockReturnValue(true);
    click(render(), 'Reset to defaults');
    expect(workspace().replacement).toBe(1);
    expect(workspace().state).toEqual(freshDefaultState());
    expect(workspace().pin).toBeNull();
  });

  it('confirms a valid import by filename, preserves state and pin on cancel, and clears the pin on replacement with matching IDs', async () => {
    const { render, workspace, importFile, confirm, alert, pin } = setup();
    const current = workspace().state;
    const replacement = { ...current, inputs: { ...current.inputs, scenarioName: 'Replacement scenario' } };
    await importFile(JSON.stringify(replacement));
    expect(confirm).toHaveBeenCalledWith('Replace the current scenario with replacement.json? To keep the current one, cancel and export it first.');
    expect(workspace().state).toBe(current);
    expect(workspace().pin).toEqual(pin);
    expect(workspace().replacement).toBe(0);
    const session = workspace().mapSession;
    click(render(), 'Calculator');
    confirm.mockReturnValue(true);
    await importFile(JSON.stringify(replacement));
    click(render(), 'Link workspace');
    expect(workspace().replacement).toBe(1);
    expect(workspace().mapSession).toBe(session);
    expect(workspace().state.inputs.scenarioName).toBe('Replacement scenario');
    expect(workspace().state.map.selectedId).toBe(pin.rxId);
    expect(workspace().state.map.sensors.map(s => s.id)).toEqual(current.map.sensors.map(s => s.id));
    expect(workspace().pin).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  it.each(['{', '{}'])('alerts without asking to replace the current scenario for invalid input %s', async contents => {
    const { workspace, importFile, confirm, alert, pin } = setup();
    const current = workspace().state;
    await importFile(contents);
    expect(alert).toHaveBeenCalledWith('This file is not a valid Friis RF Planner scenario.');
    expect(confirm).not.toHaveBeenCalled();
    expect(workspace().state).toBe(current);
    expect(workspace().pin).toEqual(pin);
    expect(workspace().replacement).toBe(0);
  });

  it('confirms sensor deletion and clears its link and Aim at references only on acceptance', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    state.map.useTerrainElevation = false;
    state.map.selectedId = tx.id;
    rx.desiredTxIds = [tx.id];
    rx.antenna.aimAtId = tx.id;
    let current = state;
    const setState = vi.fn<ComponentProps<typeof MapWorkspace>['setState']>(update => {
      current = typeof update === 'function' ? update(current) : update;
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('window', { confirm });
    let list: ReactNode;
    function Probe() {
      const workspace = MapWorkspace({ state, setState, pin: null, setPin: noop, elevation: useElevationTiles(), buildings: useBuildingTiles(), replacement: 0, mapSession: { current: {} } });
      const props = findElement<ComponentProps<typeof SensorListCard>>(workspace, element => element.type === SensorListCard)!.props;
      list = SensorListCard(props);
      return null;
    }
    renderToStaticMarkup(<Probe />);
    click(list, `Delete ${tx.name}`);
    expect(confirm).toHaveBeenCalledWith(`Remove ${tx.name}? Links and Aim at references to it are cleared.`);
    expect(setState).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    button(list, `Delete ${tx.name}`).onClick!({ currentTarget: { closest: () => null } } as never);
    expect(current.map.selectedId).toBeNull();
    expect(current.map.sensors).toEqual([{ ...rx, desiredTxIds: 'auto', antenna: { ...rx.antenna, aimAtId: null } }]);
  });
});

describe('SensorMap camera', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  const setup = (workspace?: unknown, width = workspace ? 1300 : 800) => {
    const events = new Map<string, () => void>();
    const sources = new Map<string, { setData: () => void }>();
    let center = [103.82, 1.35];
    let zoom = 14;
    let minZoom = 10.5;
    const cameraForBounds = vi.fn<() => { zoom: number } | undefined>(() => ({ zoom: 16 }));
    const fitBounds = vi.fn((bounds: maplibregl.LngLatBounds, options: { duration: number; padding: unknown }) => {
      if (options.duration === 0) {
        center = bounds.getCenter().toArray();
        zoom = Math.max(minZoom, cameraForBounds()!.zoom);
      }
    });
    const easeTo = vi.fn();
    const map = {
      fitBounds, easeTo, cameraForBounds,
      setMinZoom: (value: number) => { minZoom = value; },
      on: (event: string, listener: () => void) => { events.set(event, listener); },
      off: noop, addLayer: noop, getLayer: noop, setLayoutProperty: noop, setPaintProperty: noop, remove: noop,
      addSource: (id: string) => { sources.set(id, { setData: noop }); },
      getSource: (id: string) => sources.get(id),
      touchZoomRotate: { disableRotation: noop }, keyboard: { disableRotation: noop },
      getCenter: () => ({ lng: center[0], lat: center[1] }),
      getZoom: () => zoom, getBearing: () => 0, getPitch: () => 0,
      getBounds: () => new maplibregl.LngLatBounds([center[0] - 0.02, center[1] - 0.02], [center[0] + 0.02, center[1] + 0.02]),
      project: ([lon, lat]: number[]) => ({ x: 400 + (lon - center[0]) * 20000, y: 300 - (lat - center[1]) * 15000 }),
    };
    const createMap = vi.spyOn(maplibregl, 'Map').mockImplementation(function (options) {
      center = options.center as number[];
      minZoom = options.minZoom!;
      zoom = Math.max(minZoom, options.zoom!);
      events.clear();
      sources.clear();
      return map as never;
    });
    vi.spyOn(maplibregl, 'Marker').mockImplementation(function () {
      let position: number[];
      const marker = { setLngLat: (at: number[]) => { position = at; return marker; }, getLngLat: () => position, addTo: () => marker, on: noop, remove: noop };
      return marker as never;
    });
    const container = { clientWidth: width, clientHeight: 600, parentElement: workspace };
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), clearTimeout });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '', position: 'absolute', visibility: 'visible' }));
    vi.stubGlobal('document', { createElement: () => ({ setAttribute: noop, addEventListener: noop, querySelector: (selector: string) => selector === '.sensor-marker-label' ? { offsetWidth: 20 } : null, dataset: {} }) });
    const state = freshDefaultState();
    const mapSession = { current: {} };
    const props: ComponentProps<typeof SensorMap> = {
      sensors: state.map.sensors, antennaModels: [], selectedId: null, tones: {}, links: [], zones: null, rings: [],
      basemap: 'onemap', onBasemapFallback: noop, frequencyGhz: 5.8, handleRef: { current: null },
      onSelect: noop, onDrag: noop, onDragEnd: noop, onNudge: noop, onRotate: noop, onView: vi.fn(),
      replacement: 0, mapSession,
    };
    const mount = () => renderWithState(() => SensorMap(props), true, tree => {
      const canvas = findElement<ComponentProps<'div'>>(tree, element => element.props.className === 'map-canvas')!;
      (canvas.props.ref as { current: unknown }).current = container;
    });
    const emit = (type: string) => events.get(type)?.();
    return { createMap, map, fitBounds, easeTo, state, props, mount, emit };
  };

  it('fits imported sensors inside the floating cards and measured drawer', () => {
    const overlays = new Map([
      ['.map-toolbar', { offsetTop: 12, offsetHeight: 40 }],
      ['.link-budget-drawer', { offsetTop: 350, offsetHeight: 240 }],
      ['.sensor-list-card', { offsetLeft: 10, offsetWidth: 264, offsetHeight: 100 }],
      ['.selected-sensor-card', { offsetLeft: 950, offsetWidth: 340, offsetHeight: 200 }],
    ]);
    const workspace = { classList: { contains: () => false }, querySelector: (selector: string) => overlays.get(selector) };
    const { fitBounds, props, mount, emit } = setup(workspace);
    const render = mount();
    render();
    emit('load');
    render();
    expect(fitBounds.mock.lastCall?.[1].padding).toEqual({ top: 124, bottom: 322, left: 322, right: 398 });

    overlays.set('.link-budget-drawer', { offsetTop: 500, offsetHeight: 90 });
    props.replacement += 1;
    render();
    expect(fitBounds.mock.lastCall?.[1].padding).toEqual({ top: 124, bottom: 172, left: 322, right: 398 });
  });

  it('fits with default padding when desktop overlays exceed the map width', () => {
    const overlays = new Map([
      ['.link-settings-card', { offsetLeft: 10, offsetWidth: 594, offsetHeight: 200 }],
      ['.selected-sensor-card', { offsetLeft: 674, offsetWidth: 340, offsetHeight: 200 }],
    ]);
    const workspace = { classList: { contains: () => false }, querySelector: (selector: string) => overlays.get(selector) };
    const { fitBounds, props, mount, emit } = setup(workspace, 1024);
    const render = mount();
    render();
    emit('load');
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds.mock.lastCall?.[1].padding).toEqual({ top: 72, bottom: 72, left: 48, right: 48 });

    props.handleRef.current?.fitSensors();
    expect(fitBounds).toHaveBeenCalledTimes(2);
  });

  it('retries a replacement fit if the camera was unavailable', () => {
    const { map, fitBounds, props, mount, emit } = setup();
    const render = mount();
    render();
    emit('load');
    render();

    map.cameraForBounds.mockReturnValueOnce(undefined);
    props.replacement += 1;
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);

    render();
    expect(fitBounds).toHaveBeenCalledTimes(2);
    render();
    expect(fitBounds).toHaveBeenCalledTimes(2);
  });

  it('fits once at load and once per replacement, including a replacement while closed', () => {
    const { createMap, map, fitBounds, props, mount, emit } = setup();
    let render = mount();
    render();
    expect(fitBounds).not.toHaveBeenCalled();
    emit('load');
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(props.handleRef.current?.getView().center).toEqual({ lat: map.getCenter().lat, lon: map.getCenter().lng });

    props.sensors = props.sensors.map(sensor => ({ ...sensor, lon: 103.95 }));
    emit('resize');
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);

    props.replacement = 1;
    render();
    expect(fitBounds).toHaveBeenCalledTimes(2);
    expect(fitBounds.mock.lastCall?.[0].getCenter().lng).toBeCloseTo(103.95);

    emit('moveend');
    const lastCenter = map.getCenter();
    render = mount();
    render();
    expect(createMap.mock.lastCall?.[0].center).toEqual([lastCenter.lng, lastCenter.lat]);
    emit('load');
    render();
    expect(fitBounds).toHaveBeenCalledTimes(2);

    props.replacement = 2;
    render = mount();
    render();
    emit('load');
    render();
    expect(fitBounds).toHaveBeenCalledTimes(3);
  });

  it('waits for a first sensor, fits a single sensor, and skips empty replacements', () => {
    const { fitBounds, state, props, mount, emit } = setup();
    const render = mount();
    props.sensors = [];
    render();
    emit('load');
    render();
    expect(fitBounds).not.toHaveBeenCalled();

    props.sensors = state.map.sensors.slice(0, 1);
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);
    const bounds = fitBounds.mock.lastCall![0];
    expect(bounds.getSouthWest()).toEqual(bounds.getNorthEast());

    props.sensors = [];
    props.replacement = 1;
    render();
    props.sensors = state.map.sensors;
    render();
    expect(fitBounds).toHaveBeenCalledTimes(1);
  });

  it('allows a wide fit below the usual zoom floor and restores that view on reopen', () => {
    const { map, props, mount, emit } = setup();
    props.sensors = props.sensors.map((sensor, index) => ({ ...sensor, lon: index ? 104.4 : 103.6 }));
    map.cameraForBounds.mockReturnValue({ zoom: 8.5 });
    const render = mount();
    render();
    emit('load');
    render();
    expect(map.getZoom()).toBe(8.5);

    emit('moveend');
    mount()();
    expect(map.getZoom()).toBe(8.5);
  });

  it('eases to an off-screen position at the current zoom and leaves visible positions alone', () => {
    const { map, easeTo, props, mount, emit } = setup();
    const render = mount();
    render();
    emit('load');
    render();
    const handle = props.handleRef.current!;
    handle.panTo({ lat: map.getCenter().lat, lon: map.getCenter().lng });
    expect(easeTo).not.toHaveBeenCalled();
    const offScreen = { lat: 1.45, lon: 104.1 };
    handle.panTo(offScreen);
    expect(easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [offScreen.lon, offScreen.lat] }));
    expect(easeTo.mock.lastCall?.[0]).not.toHaveProperty('zoom');
  });
});

describe('map workspace camera controls', () => {
  const setup = () => {
    let state = freshDefaultState();
    const [sensor] = state.map.sensors;
    state.map.selectedId = sensor.id;
    const setState: ComponentProps<typeof MapWorkspace>['setState'] = update => {
      state = typeof update === 'function' ? update(state) : update;
    };
    let tree: ReactNode;
    const mapSession = { current: {} };
    function Probe() {
      tree = MapWorkspace({ state, setState, pin: null, setPin: noop, elevation: useElevationTiles(), buildings: useBuildingTiles(), replacement: 0, mapSession });
      return null;
    }
    const render = renderWithState(() => {
      renderToStaticMarkup(<Probe />);
      return tree;
    }, false);
    const props = <P,>(component: (props: P) => ReactNode) =>
      findElement<P>(render(), element => element.type === component)!.props;
    const panTo = vi.fn();
    const getView = vi.fn<() => MapView>();
    props(SensorMap).handleRef.current = { fitSensors: () => true, zoomBy: noop, panTo, getView };
    return { props, sensor, panTo, getView, state: () => state };
  };

  it('routes only successful position changes from the sensor card to the camera', () => {
    const { props, sensor, panTo, state } = setup();
    const renderCard = () => {
      const cardProps = props(SelectedSensorCard);
      return renderWithState(() => SelectedSensorCard(cardProps), false)();
    };
    const latitude = () => commitField(renderCard(), 'Latitude');
    const longitude = () => commitField(renderCard(), 'Longitude');
    expect(latitude().onCommit(90)).toBe('Keep within the Singapore map area.');
    expect(latitude().onCommit(sensor.lat)).toBeUndefined();
    props(SensorMap).onDragEnd(sensor.id, { lat: sensor.lat, lon: 103.9 });
    expect(panTo).not.toHaveBeenCalled();
    expect(latitude().onCommit(1.4)).toBeUndefined();
    expect(panTo).toHaveBeenLastCalledWith({ lat: 1.4, lon: 103.9 });
    expect(longitude().onCommit(104.01)).toBeUndefined();
    expect(panTo).toHaveBeenLastCalledWith({ lat: 1.4, lon: 104.01 });
    expect(state().map.sensors[0]).toMatchObject({ lat: 1.4, lon: 104.01 });
  });

  it('adds at the live fitted centre before the view report arrives', () => {
    const { props, getView, state } = setup();
    const centre = { lat: 1.4, lon: 104.01 };
    const mapView = (center: MapView['center']): MapView => ({
      center, width: 800, height: 600, zoom: 15,
      southWest: { lat: center.lat - 0.01, lon: center.lon - 0.01 },
      northEast: { lat: center.lat + 0.01, lon: center.lon + 0.01 },
    });
    props(SensorMap).onView(mapView({ lat: 1.35, lon: 103.82 }));
    getView.mockReturnValue(mapView(centre));
    props(SensorListCard).onAdd();
    expect(state().map.sensors.at(-1)).toMatchObject(centre);
  });
});

describe('numeric input commits', () => {
  const setup = () => {
    let value = 1.23456;
    const onCommit = vi.fn((next: number) => { value = next; return undefined; });
    const field = renderInput(() => CommitField({ label: 'Value', unit: 'm', value, onCommit }));
    return { field, onCommit, setValue: (next: number) => { value = next; } };
  };

  it('skips untouched Enter and blur, including after a value changes while unfocused', () => {
    const { field, onCommit, setValue } = setup();
    field.focus();
    field.key('Enter');
    field.blur();
    setValue(2.34567);
    expect(field.value()).toBe('2.35');
    field.focus();
    field.blur();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits once on Enter then blur and accepts a second edit without refocusing', () => {
    const { field, onCommit } = setup();
    field.focus();
    field.type('2.34567');
    field.key('Enter');
    field.blur();
    expect(onCommit.mock.calls).toEqual([[2.34567]]);
    field.focus();
    field.type('3.45678');
    field.key('Enter');
    field.type('4.56789');
    field.blur();
    expect(onCommit.mock.calls).toEqual([[2.34567], [3.45678], [4.56789]]);
  });

  it('restores the display on Escape without committing on the following blur', () => {
    const { field, onCommit } = setup();
    field.focus();
    field.type('2');
    field.key('Escape');
    expect(field.value()).toBe('1.23');
    field.blur();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('restores invalid input and keeps the validation error through Enter then blur', () => {
    const { field, onCommit } = setup();
    field.focus();
    field.type('bad input');
    field.key('Enter');
    expect(field.value()).toBe('1.23');
    field.blur();
    expect(field.invalid()).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('rounds sensor coordinates for display and preserves exact coordinates through untouched focus and blur', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    Object.assign(tx, { lat: 1.296670412345, lon: 103.95085490123456 });
    rx.lat = 1.314159;
    let selected = tx;
    const onChange = vi.fn((patch: Partial<typeof tx>) => { Object.assign(selected, patch); return undefined; });
    const latitude = renderInput(() => CommitField(commitField(sensorCard(state, selected, onChange), 'Latitude')));
    const longitude = renderInput(() => CommitField(commitField(sensorCard(state, selected, onChange), 'Longitude')));
    expect(latitude.value()).toBe('1.29667');
    expect(longitude.value()).toBe('103.950855');
    longitude.focus();
    longitude.key('Enter');
    longitude.blur();
    latitude.focus();
    latitude.blur();
    expect(onChange).not.toHaveBeenCalled();
    expect(tx.lat).toBe(1.296670412345);
    expect(tx.lon).toBe(103.95085490123456);
    latitude.focus();
    latitude.type('1.29667123456');
    latitude.blur();
    selected = rx;
    expect(tx.lat).toBe(1.29667123456);
    expect(latitude.value()).toBe('1.314159');
  });

  it('round-trips per-sensor channel frequency and 0.025 MHz bandwidth', () => {
    const state = freshDefaultState();
    const [sensor] = state.map.sensors;
    Object.assign(sensor, { frequencyGhz: 5.812345678, bandwidthMhz: 0.025 });
    const onChange = vi.fn((patch: Partial<typeof sensor>) => { Object.assign(sensor, patch); return undefined; });
    const channel = () => SensorChannel({ sensor, model: state.map.rejectionModel, defaultFrequencyGhz: state.inputs.frequencyGhz, onChange });
    const frequency = renderInput(() => CommitField(commitField(channel(), 'Channel frequency')));
    const bandwidth = renderInput(() => CommitField(commitField(channel(), 'Channel bandwidth')));
    expect(frequency.value()).toBe(String(5.812345678 * 1000));
    expect(bandwidth.value()).toBe('0.025');
    bandwidth.focus();
    bandwidth.blur();
    expect(onChange).not.toHaveBeenCalled();
    bandwidth.type('0.05');
    bandwidth.key('Enter');
    bandwidth.type('0.025');
    bandwidth.blur();
    expect(onChange.mock.calls).toEqual([[{ bandwidthMhz: 0.05 }], [{ bandwidthMhz: 0.025 }]]);
    expect(sensor.bandwidthMhz).toBe(0.025);
  });

  it('keeps the Aim at target when antenna azimuth is untouched', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    const model = newSectorModel([], 'Tracking antenna');
    state.map.antennaModels = [model];
    Object.assign(tx.antenna, { modelId: model.id, aimAtId: rx.id });
    const onChange = vi.fn((patch: Partial<typeof tx>) => { Object.assign(tx, patch); return undefined; });
    const azimuth = renderInput(() => CommitField(commitField(sensorCard(state, tx, onChange), 'Azimuth')));
    azimuth.focus();
    azimuth.blur();
    expect(tx.antenna.aimAtId).toBe(rx.id);
  });

  it('commits map downtilt within −20° to 45° and keeps the Aim at target', () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    const model = newSectorModel([]);
    state.map.antennaModels = [model];
    Object.assign(tx.antenna, { modelId: model.id, aimAtId: rx.id });
    const onChange = vi.fn((patch: Partial<typeof tx>) => { Object.assign(tx, patch); return undefined; });
    const tilt = renderInput(() => CommitField(commitField(sensorCard(state, tx, onChange), 'Downtilt')));
    for (const value of ['-20.1', '45.1']) {
      tilt.type(value);
      tilt.blur();
      expect(tilt.invalid()).toBe(true);
    }
    expect(onChange).not.toHaveBeenCalled();
    for (const value of ['-20', '45']) {
      tilt.type(value);
      tilt.key('Enter');
      expect(tilt.invalid()).toBeUndefined();
      expect(tx.antenna.downtiltDeg).toBe(Number(value));
    }
    expect(tx.antenna.aimAtId).toBe(rx.id);
  });

  it('applies the same one-shot tilt from the map card and the Pointing table', () => {
    const state = freshDefaultState();
    const model = newSectorModel([]);
    const [tx, rx] = state.map.sensors;
    state.map.antennaModels = [model];
    state.map.useTerrainElevation = false;
    tx.aglM = 30;
    Object.assign(rx, offsetLatLon(tx, 100, 0), { aglM: 10 });
    Object.assign(tx.antenna, { modelId: model.id, aimAtId: rx.id });
    const onChange = vi.fn((patch: Partial<typeof tx>) => {
      Object.assign(tx, patch);
      return undefined;
    });
    const card = renderWithState(() => sensorCard(state, tx, onChange));
    let map = state.map;
    const table = renderWithState(() => AntennasTab({ map, groundAt: flat, setMap: (update) => { map = update(map); } }));
    const row = () => {
      const element = findElement<{ sensor: typeof tx; commit: unknown }>(table(), (child) => child.props.sensor?.id === tx.id && !!child.props.commit)!;
      return (element.type as (props: typeof element.props) => ReactNode)(element.props);
    };
    const clickTilt = (tree: ReactNode) => {
      const control = findElement<ComponentProps<typeof TiltTowardTarget>>(tree, (child) => child.type === TiltTowardTarget)!;
      let onClick: ComponentProps<'button'>['onClick'];
      function Probe() {
        const button = findElement<ComponentProps<'button'>>(TiltTowardTarget(control.props), (child) => child.type === 'button')!;
        onClick = button.props.onClick;
        return null;
      }
      renderToStaticMarkup(<Probe />);
      onClick!({} as never);
    };
    clickTilt(row());
    clickTilt(card());
    expect(tx.antenna.downtiltDeg).toBe(11.3);
    expect(map.sensors[0].antenna.downtiltDeg).toBe(tx.antenna.downtiltDeg);
    expect(tx.antenna.aimAtId).toBe(rx.id);
    expect(map.sensors[0].antenna.aimAtId).toBe(rx.id);
    rx.aglM = 30;
    expect(commitField(row(), 'Downtilt').value).toBe(11.3);
    expect(commitField(card(), 'Downtilt').value).toBe(11.3);
  });

  it('keeps the linked transmitter in place when Calculator distance is untouched', () => {
    let state = freshDefaultState();
    const [tx] = state.map.sensors;
    tx.lat = 1.29667123;
    state.map.useTerrainElevation = false;
    const position = { lat: tx.lat, lon: tx.lon };
    const editInput: ComponentProps<typeof CalculatorView>['editInput'] = (key, value) => {
      const edit = applyInputEdit(state, key, value, flat);
      if (!edit.ok) return edit.reason;
      state = edit.state;
    };
    const distance = renderInput(() => {
      const link = activeLinkDetails(state, flat);
      const calculator = CalculatorView({ state, link, result: calculateLink(link.inputs), objective: state.linkObjective, setObjective: noop, setState: noop, setInput: noop, editInput });
      return CommitField(commitField(calculator, 'Tx-to-Rx 3D separation'));
    });
    distance.focus();
    distance.blur();
    expect(state.map.sensors[0]).toMatchObject(position);
  });

  it('preserves untouched shared frequency and commits an edit only once', () => {
    const state = freshDefaultState();
    state.inputs.frequencyGhz = 5.812345678;
    const onChange: ComponentProps<typeof LinkSettingsCard>['onChange'] = (key, value) => { state.inputs[key] = value; };
    const update = vi.fn(onChange);
    const frequency = renderInput(() => {
      type Props = { frequencyGhz: number };
      const settings = LinkSettingsCard({ inputs: state.inputs, map: state.map, setMap: noop, onChange: update, settings: state.calculator!, updateSettings: noop });
      const control = findElement<Props>(settings, element => 'frequencyGhz' in element.props)!;
      return (control.type as (props: Props) => ReactNode)(control.props);
    });
    frequency.focus();
    frequency.key('Enter');
    frequency.blur();
    expect(state.inputs.frequencyGhz).toBe(5.812345678);
    expect(update).not.toHaveBeenCalled();
    frequency.focus();
    frequency.type('433 MHz');
    frequency.key('Enter');
    frequency.blur();
    expect(update.mock.calls).toEqual([['frequencyGhz', 0.433]]);
  });
});

describe('scenario-wide EIRP limit', () => {
  it('reads and edits the same settings in the workspace and Calculator', () => {
    const state = freshDefaultState();
    const updateSettings = (patch: Partial<NonNullable<AppState['calculator']>>) => {
      state.calculator = { ...state.calculator!, ...patch };
    };
    const workspace = () => LinkSettingsCard({ inputs: state.inputs, map: state.map, setMap: noop, onChange: noop, settings: state.calculator!, updateSettings });
    const limits = () => LimitsSection({ settings: state.calculator!, updateSettings });
    const toggle = (tree: ReactNode) => findElement<ComponentProps<typeof Toggle>>(tree, element => element.type === Toggle)!.props;
    toggle(workspace()).onChange(true);
    expect(toggle(limits()).checked).toBe(true);
    commitField(limits(), 'EIRP limit').onCommit(36.125);
    expect(commitField(workspace(), 'EIRP limit').value).toBe(36.125);
    toggle(limits()).onChange(false);
    expect(toggle(workspace()).checked).toBe(false);
  });

  it('flags infeasible desired solutions and disables Tx Apply while leaving Rx gain and distance available', () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    state.calculator = { ...state.calculator!, eirpLimitEnabled: true, eirpLimitDbm: -100 };
    const link = activeLinkDetails(state, flat);
    const result = calculateLink(link.inputs, 'desired');
    const render = () => renderToStaticMarkup(<SolveTarget link={link} result={result} details={calculatorDetails(state, link, result)} objective="desired" editInput={noop} solveState={state} open />);
    const limited = render();
    expect(limited).toContain('Exceeds the EIRP limit by');
    expect(limited).toContain('dB over the limit. This distance uses the current power.');
    const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-label="Apply ${label}"[^>]*>`))?.[0];
    for (const label of ['solved Tx power', 'gain change to Tx']) {
      expect(button(limited, label)).toContain('disabled=""');
      expect(button(limited, label)).toContain('title="Exceeds the EIRP limit by');
    }
    for (const label of ['gain change to Rx', 'solved distance']) {
      expect(button(limited, label)).toBeDefined();
      expect(button(limited, label)).not.toContain('disabled=""');
    }
    state.calculator.eirpLimitEnabled = false;
    const uncapped = render();
    expect(uncapped).not.toContain('EIRP limit');
    expect(button(uncapped, 'solved Tx power')).toBeDefined();
    expect(button(uncapped, 'solved Tx power')).not.toContain('disabled=""');
  });

  it.each([true, false])('applies a strictly protective linked power at zero margin (limit enabled: %s)', enabled => {
    const state = freshDefaultState();
    state.map.useTerrainElevation = false;
    state.map.propagationModel = 'free-space';
    state.map.sensors[1].protectionMarginDb = 0;
    const link = activeLinkDetails(state, flat);
    const result = calculateLink(link.inputs, 'avoidance');
    const target = result.receivedPowerDbm - 5;
    state.map.sensors[1].interferenceThresholdDbm = target;
    const updatedLink = activeLinkDetails(state, flat);
    const currentEirp = link.inputs.transmitPowerDbm - link.inputs.txLossDb + link.inputs.txGainDbi;
    state.calculator = { ...state.calculator!, eirpLimitEnabled: enabled, eirpLimitDbm: currentEirp - 10 };
    const editInput = vi.fn<ComponentProps<typeof SolveTarget>['editInput']>(noop);
    const tree = renderWithState(() => SolveTarget({ link: updatedLink, result, details: calculatorDetails(state, updatedLink, result), objective: 'avoidance', editInput, profileSource: { groundAt: flat, useTerrainElevation: false, ensureBox: noop }, solveState: state, open: true }));
    const button = findElement<ComponentProps<'button'>>(tree(), element => element.props['aria-label'] === 'Apply solved Tx power')!.props;
    expect(button.disabled).toBe(false);
    button.onClick!({} as never);
    const power = editInput.mock.calls[0]?.[1];
    expect(power).toBeDefined();
    const candidate = calculateLink({ ...updatedLink.inputs, transmitPowerDbm: power! }, 'avoidance');
    expect(candidate.receivedPowerDbm).toBeLessThan(target);
    if (enabled) expect(power).toBeCloseTo(link.inputs.transmitPowerDbm - 10, 10);
  });
});

describe('Solve range path data', () => {
  it.each([
    ['terrain', 'pending', 'Waiting for terrain data along this bearing'],
    ['buildings', 'pending', 'Waiting for building data along this bearing'],
    ['terrain', 'failed', 'Terrain data unavailable along this bearing'],
    ['buildings', 'failed', 'Building data unavailable along this bearing'],
  ] as const)('announces %s tiles that are %s and offers retry on failure', (layer, status, message) => {
    const state = freshDefaultState();
    const terrain = layer === 'terrain';
    state.map.useTerrainElevation = terrain;
    const groundAt = terrain
      ? Object.assign(() => null, { isPending: () => status === 'pending', isFailed: () => status === 'failed' })
      : withBuildings(flat, Object.assign(() => 0, { isPathKnown: () => false, isPathFailed: () => status === 'failed' }));
    const ensureBox = vi.fn();
    const ensureBuildings = vi.fn();
    const link = activeLinkDetails(state, groundAt);
    const result = calculateLink(link.inputs, 'desired');
    const props = { link, result, details: calculatorDetails(state, link, result), objective: 'desired' as const,
      editInput: noop, profileSource: { groundAt, useTerrainElevation: terrain, ensureBox, ensureBuildings }, solveState: state, open: true };
    const tree = renderWithState(() => SolveTarget(props))();
    const card = findElement<ComponentProps<'div'>>(tree, element => element.props.className === 'solve-card')!;
    const html = renderToStaticMarkup(card);
    expect(html).toMatch(new RegExp(`role="status"[^>]*>${message}<`));
    expect(html.includes('>Retry</button>')).toBe(status === 'failed');
    if (status === 'failed') {
      type RetryProps = { issue: string };
      const retry = findElement<RetryProps>(card, element => element.props.issue === `${layer} failed`)!;
      const button = (retry.type as (props: RetryProps) => ReactElement<ComponentProps<'button'>>)(retry.props);
      ensureBox.mockClear();
      ensureBuildings.mockClear();
      button.props.onClick!({} as never);
      if (terrain) {
        expect(ensureBox).toHaveBeenCalledWith(expect.any(Object), expect.any(Object), expect.any(Number), true);
        expect(ensureBuildings).not.toHaveBeenCalled();
      } else {
        expect(ensureBuildings).toHaveBeenCalledWith([[link.pair!.rx, expect.any(Object)]], true);
        expect(ensureBox).not.toHaveBeenCalled();
      }
    }
  });
});

describe('copied clearance and mask help', () => {
  afterEach(() => vi.unstubAllGlobals());

  const copy = async (tree: ReactNode) => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await findElement<ComponentProps<'button'>>(tree, element => element.type === 'button' && element.props.children === 'Copy link budget')!.props.onClick!({} as never);
    return writeText.mock.calls[0][0];
  };

  it('copies a computed path clearance and omits it after the pair changes', async () => {
    vi.stubGlobal('window', { setTimeout: noop, clearTimeout: noop });
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    const other = { ...tx, id: 'other', ...offsetLatLon(tx, 500, 0) };
    state.map.sensors.push(other);
    state.map.useTerrainElevation = false;
    const profileSource = { groundAt: flat, useTerrainElevation: false, ensureBox: noop };
    const forTx = (txId: string) => activeLinkDetails(state, flat, { txId, rxId: rx.id, scope: 'pair' });
    let link = forTx(tx.id);
    const tree = renderWithState(() => CalculatorView({ state, link, profileSource, result: calculateLink(link.inputs, 'desired'), objective: 'desired', setObjective: noop, setState: noop, setInput: noop, editInput: noop }));
    const tab = (id: 'clearance' | 'budget') => findElement<ComponentProps<typeof CalculatorAnalysisPanel>>(tree(), element => element.type === CalculatorAnalysisPanel)!.props.onTabChange(id);
    expect(await copy(tree())).not.toContain('Clearance (60% F1)');
    tab('clearance');
    expect(await copy(tree())).toMatch(/Clearance \(60% F1\): (Pass|Fail)/);
    tab('budget');
    expect(await copy(tree())).toContain('Clearance (60% F1)');
    link = forTx(other.id);
    expect(link.pair?.tx.id).toBe(other.id);
    expect(await copy(tree())).not.toContain('Clearance (60% F1)');
  });

  it('labels manual clearance as assumed obstruction in an unlinked budget', async () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const link = activeLinkDetails(state, flat);
    const tree = renderWithState(() => CalculatorView({ state, link, result: calculateLink(link.inputs, 'desired'), objective: 'desired', setObjective: noop, setState: noop, setInput: noop, editInput: noop }));
    const budget = await copy(tree());
    expect(budget).toMatch(/Clearance \(60% F1\): Fail[^\n]+assumed obstruction/);
    expect(budget).not.toMatch(/(?:Tx|Rx) position/);
  });

  it('defines channel-centre offset and the overlap and first-step rules', () => {
    const html = renderToStaticMarkup(<RejectionMaskEditor mask={[{ offsetMhz: 20, rejectionDb: 30 }]} onChange={noop} />);
    expect(html).toContain('Offset is the gap in MHz between the Tx and Rx channel centres. Overlapping channels use the in-band overlap instead. Offsets below the first step use its rejection.');
  });
});

describe('workspace coverage worker', () => {
  afterEach(() => vi.unstubAllGlobals());

  const setup = () => {
    const workers: MockWorker[] = [];
    class MockWorker {
      onmessage?: (event: { data: ReturnType<typeof computeCoverage> }) => void;
      onerror?: () => void;
      postMessage = vi.fn<(request: FieldRequest) => void>();
      terminate = vi.fn();
      constructor() { workers.push(this); }
      complete() {
        const request = this.postMessage.mock.lastCall![0];
        if (request.kind !== 'coverage') throw new Error('Expected a coverage request');
        this.onmessage?.({ data: computeCoverage(request) });
      }
    }
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    const flush = () => {
      const queued = [...frames.values()];
      frames.clear();
      queued.forEach(callback => callback(0));
    };
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('document', { addEventListener: noop, removeEventListener: noop });
    vi.stubGlobal('window', { addEventListener: noop, removeEventListener: noop });
    const state = freshDefaultState();
    const tx = state.map.sensors.find(sensor => sensor.role === 'tx')!;
    Object.assign(state.map, { selectedId: tx.id, useTerrainElevation: false, buildings: false, propagationModel: 'terrain' });
    const mapSession = { current: {} };
    let tree: ReactNode;
    function Probe() {
      tree = MapWorkspace({ state, setState: noop, pin: null, setPin: noop, elevation: useElevationTiles(), buildings: useBuildingTiles(), replacement: 0, mapSession });
      return null;
    }
    const render = renderWithState(() => { renderToStaticMarkup(<Probe />); return tree; });
    const map = () => findElement<ComponentProps<typeof SensorMap>>(render(), element => element.type === SensorMap)!.props;
    map().onView({ center: tx, width: 120, height: 90, zoom: 15,
      southWest: offsetLatLon(tx, -500, -500), northEast: offsetLatLon(tx, 500, 500) });
    map();
    flush();
    const activeWorkers = () => workers.filter(worker => worker.postMessage.mock.lastCall?.[0].kind === 'coverage');
    return { render, map, flush, tx, activeWorkers };
  };

  it('clears refining on worker error and retries coverage with a new worker', () => {
    const { render, map, flush, activeWorkers } = setup();
    expect(renderToStaticMarkup(render())).toContain('Refining coverage…');
    const [failed] = activeWorkers();
    failed.onerror!();
    expect(failed.terminate).toHaveBeenCalledOnce();
    const html = renderToStaticMarkup(render());
    expect(html).not.toContain('Refining coverage…');
    expect(html).toContain('Coverage failed');
    const retry = findElement<ComponentProps<'button'>>(render(), element => element.type === 'button' && element.props.children === 'Retry')!;
    retry.props.onClick!({} as never);
    expect(renderToStaticMarkup(render())).toContain('Refining coverage…');
    flush();
    const replacement = activeWorkers()[1];
    expect(replacement).toBeDefined();
    replacement.complete();
    expect(map().zones).not.toBeNull();
    expect(renderToStaticMarkup(render())).not.toMatch(/Coverage failed|Refining coverage…/);
  });

  it('keeps the reprojected Terrain Range on screen while the moved Tx refines', () => {
    const { map, flush, tx, activeWorkers } = setup();
    const [worker] = activeWorkers();
    worker.complete();
    const before = map().zones;
    expect(before).not.toBeNull();
    map().onDrag(tx.id, offsetLatLon(tx, 100, 0));
    // The last result follows the transmitter (by design) until the new one arrives.
    expect(map().zones).not.toBeNull();
    flush();
    worker.complete();
    expect(map().zones).not.toBeNull();
    expect(map().zones).not.toBe(before);
  });

  it('recovers on the next coverage request after a worker fails with a queued edit', () => {
    const { render, map, flush, tx, activeWorkers } = setup();
    const [failed] = activeWorkers();
    map().onDrag(tx.id, offsetLatLon(tx, 100, 0));
    map();
    flush();
    expect(failed.postMessage).toHaveBeenCalledOnce();
    failed.onerror!();
    expect(renderToStaticMarkup(render())).toContain('Coverage failed');

    const latest = offsetLatLon(tx, 200, 0);
    map().onDrag(tx.id, latest);
    map();
    flush();
    const replacement = activeWorkers()[1];
    expect(replacement.postMessage).toHaveBeenCalledWith(expect.objectContaining({ tx: expect.objectContaining(latest) }));
    replacement.complete();
    expect(map().zones).not.toBeNull();
  });
});

describe('workspace link budget', () => {
  afterEach(() => vi.unstubAllGlobals());
  const setup = () => {
    const state = freshDefaultState();
    const [tx, rx] = state.map.sensors;
    Object.assign(rx, { name: 'RX-B', objective: 'avoidance', frequencyGhz: 2.6, acrDb: 25, interferenceThresholdDbm: -107 });
    const near = { ...tx, ...offsetLatLon(rx, 500, 0), name: 'Other-TX2', frequencyGhz: 2.7 };
    const far = { ...tx, ...offsetLatLon(rx, 2500, 0), id: 'prop-tx', name: 'Prop-TX', frequencyGhz: 2.6 };
    const unknown = { ...far, ...offsetLatLon(rx, 1500, 0), id: 'unknown-tx', name: 'Unknown TX', powerDbm: 40 };
    Object.assign(state.map, { sensors: [unknown, near, far, rx], selectedId: rx.id, propagationModel: 'free-space', useTerrainElevation: true, rejectionModel: 'simple' });
    const groundAt: GroundAt = p => p.lon === unknown.lon ? null : 0;
    const pairs = evaluatePairs(state.map, state.inputs, groundAt);
    near.powerDbm += -115.07 - pairs[1].result.receivedPowerDbm;
    far.powerDbm += -105.02 - pairs[2].result.receivedPowerDbm;
    return { state, near, far, rx, groundAt };
  };

  const renderDrawer = (state: AppState, groundAt: GroundAt, pin: LinkPin | null, onPin = vi.fn()) => {
    const pairs = evaluatePairs(state.map, state.inputs, groundAt);
    type DrawerProps = ComponentProps<typeof LinkBudgetDrawer>;
    const Drawer = (LinkBudgetDrawer as MemoExoticComponent<(props: DrawerProps) => ReactNode>).type;
    let selector: ComponentProps<'select'> | undefined;
    function Probe() {
      const tree = Drawer({ state, pairs, assessments: assessAll(state.map, pairs), groundAt, pin, onPin, onEdit: noop, open: true, onToggle: noop, size: null, onResize: noop });
      selector = findElement<ComponentProps<'select'>>(tree, element => element.type === 'select')?.props;
      return tree;
    }
    const html = renderToStaticMarkup(<Probe />);
    return { html, selector: selector!, onPin };
  };

  const calculatorApp = (state: AppState, pin?: LinkPin, mode?: 'linked') => {
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) =>
      key === 'friis-rf:pref:calculator-mode' && mode ? JSON.stringify(mode) : null,
    } });
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'friis-rf-planner-v3-state' ? JSON.stringify(state) : null });
    let tree: ReactNode;
    function Probe() { tree = App(); return null; }
    const render = renderWithState(() => { renderToStaticMarkup(<Probe />); return tree; }, false);
    const navigate = (label: string) => findElement<ComponentProps<'button'>>(render(),
      element => element.type === 'button' && element.props['aria-label'] === label)!.props.onClick!({} as never);
    const workspace = () => {
      navigate('Link workspace');
      return findElement<ComponentProps<typeof MapWorkspace>>(render(), element => 'setPin' in element.props)!.props;
    };
    if (pin) { workspace().setPin(pin); navigate('Calculator'); }
    const calculator = () => findElement<ComponentProps<typeof CalculatorView>>(render(), element => element.type === CalculatorView)!;
    return {
      render,
      calculator,
      workspace,
      navigate,
      html: () => renderToStaticMarkup(calculator()),
      choose: (label: string) => {
        const props = calculator().props;
        let button: ComponentProps<'button'> | undefined;
        function Controls() {
          const controls = CalculatorView(props);
          button = findElement<ComponentProps<'button'>>(controls, element => element.type === 'button' &&
            Children.toArray(element.props.children).some(child => typeof child === 'string' && child.trim() === label))?.props;
          return null;
        }
        renderToStaticMarkup(<Controls />);
        button!.onClick!({} as never);
      },
    };
  };

  const objectiveBadge = (html: string) => html.match(/<span>Objective<\/span>(<span class="status [^>]+>[^<]+<\/span>)/)?.[1];

  it('uses the workspace verdict and protected limit for a matrix-pinned interferer', async () => {
    const { state, near, far, rx } = setup();
    state.map.useTerrainElevation = false;
    rx.objective = 'desired';
    rx.desiredTxIds = [near.id];
    const pin: LinkPin = { rxId: rx.id, txId: far.id, scope: 'pair' };
    const app = calculatorApp(state, pin, 'linked');
    const html = app.html();
    const badge = '<span class="status status-possible-interference">Possible interference</span>';
    const drawer = renderDrawer(state, flat, pin).html;
    const avoidanceObjective = 'Tx and Rx should stay isolated: received power should stay below the interference threshold minus the protection margin.';
    expect(drawer).toContain(badge);
    expect(drawer).toContain(avoidanceObjective);
    expect(html).toContain(avoidanceObjective);
    expect(objectiveBadge(html)).toBe(badge);
    expect(html).toContain('Receives −105.02 dBm; protected limit −110.00 dBm. 4.98 dB over the limit.');
    expect(html).toContain('RX-B treats this Tx as an interferer. Changing the objective here also changes it on RX-B.');
    expect(html).toContain('class="meter-marker threshold-marker"');
    expect(html).toContain('<p>Protected limit -110.00 dBm</p>');

    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const props = app.calculator().props;
    let copy: ComponentProps<'button'>['onClick'];
    function Copy() {
      copy = findElement<ComponentProps<'button'>>(CalculatorView(props),
        element => element.type === 'button' && element.props.children === 'Copy link budget')!.props.onClick;
      return null;
    }
    renderToStaticMarkup(<Copy />);
    await copy!({} as never);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Objective: Interference avoidance'));

    app.navigate('Placements');
    const placement = renderToStaticMarkup(app.render());
    expect(placement).toContain('<b>interference avoidance</b>');
    expect(placement).toMatch(/<td><span class="status status-(below-interference-threshold|possible-interference)">/);
  });

  it('shows the fade target and the same C/I-aware verdict as the drawer for a desired pair', () => {
    const { state, near, far, rx } = setup();
    state.map.useTerrainElevation = false;
    state.linkObjective = 'avoidance';
    Object.assign(rx, { objective: 'desired', desiredTxIds: [far.id], sensitivityDbm: -85, fadeMarginTargetDb: 15, requiredCiDb: 10 });
    far.powerDbm += 35;
    near.powerDbm += 40;
    const html = calculatorApp(state, undefined, 'linked').html();
    const summary = 'Receives −70.02 dBm; needs −70.00 dBm (sensitivity −85.00 + 15.00 dB fade target). Short by 0.02 dB.';
    const badge = '<span class="status status-interfered-link">Interfered link</span>';
    expect(renderDrawer(state, flat, null).html).toContain(badge);
    expect(objectiveBadge(html)).toBe(badge);
    expect(html).toContain('Target 15.00 dB');
    expect(html).toContain('RX-B judges this link as desired. Changing the objective here also changes it on RX-B.');
    expect(html.indexOf(summary)).toBeGreaterThan(-1);
    expect(html.indexOf(summary)).toBeLessThan(html.indexOf('MODEL INPUTS'));
    expect(html.indexOf(badge, html.indexOf(summary))).toBeLessThan(html.indexOf('MODEL INPUTS'));
    const resultsRail = html.slice(html.indexOf('<aside class="results-column">'));
    expect(resultsRail.indexOf(summary)).toBeGreaterThan(-1);
    expect(resultsRail.indexOf(summary)).toBeLessThan(resultsRail.indexOf('verdict-rows'));
  });

  it.each(['intended', 'avoidance', 'auto', 'explicit'] as const)('writes the toggle through for a linked %s receiver and keeps the shown pair', mode => {
    const { state, near, far, rx } = setup();
    state.map.useTerrainElevation = false;
    rx.objective = mode === 'avoidance' ? 'avoidance' : 'default';
    rx.desiredTxIds = mode === 'auto' ? 'auto' : [mode === 'intended' ? far.id : near.id];
    const pin: LinkPin = { rxId: rx.id, txId: far.id, scope: 'pair' };
    if (mode === 'intended') near.powerDbm += 40;
    const app = calculatorApp(state, mode === 'intended' ? undefined : pin, 'linked');
    app.choose(mode === 'intended' ? 'Interference avoidance' : 'Desired communication');
    expect(app.calculator().props.link.pair?.tx.id).toBe(far.id);
    const workspace = app.workspace();
    const changed = workspace.state.map.sensors.find(sensor => sensor.id === rx.id);
    expect(changed?.objective).toBe(mode === 'intended' ? 'avoidance' : mode === 'avoidance' ? 'desired' : 'default');
    expect(changed?.desiredTxIds).toEqual(mode === 'intended' || mode === 'avoidance' ? [far.id] : [near.id, far.id]);
    expect(workspace.state.linkObjective).toBe(state.linkObjective);
    expect(workspace.pin).toEqual(pin);
  });

  it('defaults to Standalone and keeps Calculator edits away from a populated workspace', () => {
    const { state } = setup();
    const app = calculatorApp(state);
    const initial = app.calculator().props;
    expect(initial.link.pair).toBeNull();
    initial.setInput('transmitPowerDbm', 12);
    initial.setInput('frequencyGhz', 2.4);
    app.choose('Interference avoidance');
    const updated = app.calculator().props;
    expect(updated.link.inputs).toMatchObject({ transmitPowerDbm: 12, frequencyGhz: 2.4 });
    expect(updated.objective).toBe('avoidance');
    expect(updated.state.inputs).toBe(initial.state.inputs);
    expect(updated.state.map).toBe(initial.state.map);
    expect(updated.state.linkObjective).toBe('desired');
    expect(app.html()).not.toContain('From the Link workspace');
  });

  it('describes received power as provisional while the active path loads', () => {
    const { state } = setup();
    expect(calculatorApp(state, undefined, 'linked').html()).toContain('Received power is provisional: path data is loading.');
  });

  it('shows RX-B’s strongest path in the Calculator and drawer, orders unknowns last, and pins an interferer', () => {
    const { state, near, far, rx, groundAt } = setup();
    const { html, selector, onPin } = renderDrawer(state, groundAt, null);
    expect(html).toContain('Prop-TX → RX-B · <b>-105.02 dBm</b>');
    expect(renderCalculator(state, groundAt)).toContain('value="Prop-TX"');
    expect(html.match(/<option[^>]*>[^<]*<\/option>/g)).toEqual([
      '<option value="" selected="">Strongest (re-ranks as you edit)</option>',
      `<option value="${far.id}">Prop-TX</option>`,
      `<option value="${near.id}">Other-TX2</option>`,
      '<option value="unknown-tx">Unknown TX (unknown path)</option>',
    ]);
    selector.onChange!({ target: { value: near.id } } as never);
    const pin: LinkPin = { rxId: rx.id, txId: near.id, scope: 'pair' };
    expect(onPin).toHaveBeenLastCalledWith(pin);
    expect(renderDrawer(state, groundAt, pin).html).toContain('Other-TX2 → RX-B · <b>-115.07 dBm</b>');
    selector.onChange!({ target: { value: '' } } as never);
    expect(onPin).toHaveBeenLastCalledWith(null);
  });

  it('labels the nearest fallback when every path is unknown', () => {
    const { state } = setup();
    const { html } = renderDrawer(state, () => null, null);
    expect(html).toContain('Nearest (all paths unknown)');
    expect(html).toContain('Other-TX2 → RX-B');
  });

  it('uses the same transmitter for Range and keeps a drawer edit on its interferer', () => {
    const { state, near, far, rx, groundAt } = setup();
    const setPin = vi.fn();
    const setState = vi.fn();
    const renderWorkspace = (pin: LinkPin | null = null) => {
      let onEdit: ComponentProps<typeof LinkBudgetDrawer>['onEdit'] | undefined;
      function Workspace() {
        const elevation = { ...useElevationTiles(), groundAt };
        const buildings = useBuildingTiles();
        const tree = MapWorkspace({
          state, setState, pin, setPin, elevation, buildings, replacement: 0, mapSession: { current: {} },
        });
        onEdit = findElement<ComponentProps<typeof LinkBudgetDrawer>>(tree, element => element.type === LinkBudgetDrawer)!.props.onEdit;
        return tree;
      }
      return { html: renderToStaticMarkup(<Workspace />), onEdit: onEdit! };
    };
    const strongest = renderWorkspace();
    expect(strongest.html).toContain('Range of Prop-TX');
    expect(strongest.html).toContain('<span>Avoidance</span>');
    expect(strongest.onEdit('transmitPowerDbm', -50)).toBeUndefined();
    expect(setPin).toHaveBeenLastCalledWith({ rxId: rx.id, txId: far.id, scope: 'pair' });
    const edited: AppState = setState.mock.lastCall![0];
    expect(edited.map.sensors.find(s => s.id === far.id)?.powerDbm).toBe(-50);
    expect(edited.map.sensors.find(s => s.id === near.id)?.powerDbm).toBe(near.powerDbm);
    Object.assign(state, edited);
    expect(renderWorkspace(setPin.mock.lastCall![0]).html).toContain('Range of Prop-TX');
    expect(renderWorkspace().html).toContain('Range of Other-TX2');
  });
});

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

  it.each(['isPending', 'isFailed'] as const)('explains missing elevation when the path %s', status => {
    const state = freshDefaultState();
    state.map.useTerrainElevation = true;
    state.map.propagationModel = 'terrain';
    const groundAt: GroundAt = Object.assign(() => null, { [status]: () => true });
    const html = renderCalculator(state, groundAt, { groundAt, useTerrainElevation: true, ensureBox: noop });
    if (status === 'isPending') {
      expect(html).toContain('Waiting for data');
      expect(html).toContain('Received power is provisional: path data is loading.');
      expect(html).toContain('Elevation loading');
      expect(html).not.toContain('Elevation unavailable');
    } else {
      expect(html).toContain('Terrain data unavailable');
      expect(html).toContain('>Retry</button>');
      expect(html).toContain('Elevation unavailable');
      expect(html).not.toContain('Waiting for data');
    }
    expect(html).not.toContain('Open the Link workspace to load it');
  });

  it('shows the elevation callout with a missing interior profile', () => {
    const state = freshDefaultState();
    state.map.useTerrainElevation = true;
    state.map.propagationModel = 'terrain';
    const gap: GroundAt = p => state.map.sensors.some(s => p.lat === s.lat && p.lon === s.lon) ? 0 : null;
    const html = renderCalculator(state, gap);
    expect(html).toContain('Invalid input');
    expect(html).toContain('Received power is provisional: elevation data missing.');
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

describe('Guide and mobile navigation', () => {
  it('links from the Guide introduction to a glossary with a definition and example for each term', () => {
    sweepView.current = 'guide';
    let html: string;
    try {
      html = renderToStaticMarkup(<App />);
    } finally {
      sweepView.current = 'calculator';
    }
    expect(html).toMatch(/<a[^>]* href="#glossary">New to RF\? Start with the glossary<\/a>/);
    const glossary = html.match(/<section[^>]* id="glossary"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(glossary).toContain('>Glossary</h3>');
    const terms = Array.from(glossary.matchAll(/<dt>([^<]+)<\/dt>/g), match => match[1]);
    expect(terms).toEqual([
      'dBm', 'dBi', 'EIRP', 'FSPL', 'Receiver sensitivity', 'Fade margin', 'Link margin',
      'Interference threshold', 'Protected limit / protection margin', 'I/N', 'C/I', 'ACR', 'XPD',
      'Aggregate vs worst-single interference',
    ]);
    const entries = glossary.match(/<dl[^>]*>[\s\S]*?<\/dl>/)?.[0] ?? '';
    expect(entries.match(/<\/dt><dd>[^<]+<\/dd><dd>[^<]+<\/dd>/g)).toHaveLength(terms.length);
  });

  it('places the sticky navigation and compact header before the Calculator summary and inputs', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toMatch(/<aside class="sidebar">[\s\S]*<nav class="section-nav"[^>]*>[\s\S]*<\/nav>[\s\S]*?<\/aside><main><header class="topbar">/);
    expect(html).toMatch(/<header class="topbar">[\s\S]*?<\/header><div class="content">[\s\S]*?class="panel compact-objective-result"[\s\S]*?class="panel inputs-panel"/);
  });
});

it.each(['distance', 'gain'])('keeps manual channel rejection and XPD in the %s sweep', view => {
  const state = freshDefaultState();
  state.map.sensors = [];
  Object.assign(state.calculator!.standalone!.channel!, {
    enabled: true, txCentreMhz: 5800, rxCentreMhz: 5900, acrDb: 30, rxPolarization: 'H',
  });
  state.distanceSweep.minDistanceM = state.inputs.distanceM;
  state.gainSweep.minGainDbi = state.inputs.txGainDbi;
  state.gainSweep.distancesM[0] = state.inputs.distanceM;
  state.gainSweep.gainToSweep = 'tx';
  const expected = calculateLink(activeLinkDetails({ ...state, calculator: state.calculator!.standalone }, flat).inputs).receivedPowerDbm;
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(state) });
  sweepView.current = view;
  try {
    expect(renderToStaticMarkup(<App />)).toContain(`<td>${formatNumber(expected)}</td>`);
  } finally {
    sweepView.current = 'calculator';
    vi.unstubAllGlobals();
  }
});

it('reads the checked placement grid location as text', () => {
  const render = renderWithState(() => CoverageLegend({
    objective: 'desired', showAll: false, onShowAll: noop, terrain: false, coverageStyle: 'bands',
    onCoverageStyle: noop, coverageLayer: 'placement', onCoverageLayer: noop, placementName: 'Transmitter',
    mapCentre: SG_REFERENCE,
    placementResult: {
      jobId: 1, bounds: { minX: -10, maxX: 10, minY: -10, maxY: 10 }, cols: 2, rows: 2, cellSizeM: 10,
      classes: Uint8Array.of(0, 0, 0, 0, PLACEMENT.safe, 0, 0, 0, 0), interference: new Uint8Array(9),
      outlines: { sensitivity: [], required: [], interference: [] },
    },
  }), false);
  const check = findElement<ComponentProps<'button'>>(render(), el => el.props.children === 'Check placement at map centre')!;
  check.props.onClick!({} as never);
  const status = findElement<ComponentProps<'span'>>(render(), el => el.props.role === 'status');
  expect(status?.props.children).toMatch(/^Safe at /);
});

it('moves and selects sensor detail tabs with the keyboard', () => {
  const state = freshDefaultState();
  const pairs = evaluatePairs(state.map, state.inputs, flat);
  const render = renderWithState(() => SelectedSensorCard({
    sensor: state.map.sensors[0], map: state.map, pairs, assessments: assessAll(state.map, pairs),
    defaultFrequencyGhz: state.inputs.frequencyGhz, groundAt: flat, zoneInfo: null,
    onChange: noop, onRoleChange: noop, onZonesFor: noop,
  }));
  const tab = (name: string) => findElement<ComponentProps<'button'>>(render(), el => el.props.role === 'tab' && el.props.children === name)!.props;
  const focus = vi.fn();
  const getElementById = vi.fn(() => ({ focus }));
  vi.stubGlobal('document', { getElementById });
  try {
    for (const [from, key, to] of [
      ['Sensor', 'ArrowLeft', 'Coverage'], ['Coverage', 'ArrowRight', 'Sensor'],
      ['Sensor', 'ArrowRight', 'Link'], ['Link', 'Home', 'Sensor'], ['Sensor', 'End', 'Coverage'],
    ]) {
      const preventDefault = vi.fn();
      tab(from).onKeyDown?.({ key, preventDefault } as never);
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(tab(to)['aria-selected']).toBe(true);
      expect(getElementById).toHaveBeenLastCalledWith(tab(to).id);
      expect(focus).toHaveBeenCalled();
      for (const name of ['Sensor', 'Link', 'Coverage']) expect(tab(name).tabIndex).toBe(name === to ? 0 : -1);
      const panel = findElement<ComponentProps<'div'>>(render(), el => el.props.role === 'tabpanel' && el.props.id === tab(to)['aria-controls']);
      expect(panel?.props['aria-labelledby']).toBe(tab(to).id);
      expect(panel?.props.hidden).toBe(false);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(['next', 'previous', 'add', 'cancel'])('handles focus after a sensor delete: %s', target => {
  const state = freshDefaultState();
  const sensors = state.map.sensors.slice(0, target === 'add' ? 1 : 2);
  const sensor = target === 'previous' ? sensors[1] : sensors[0];
  const pairs = evaluatePairs(state.map, state.inputs, flat);
  const onRemove = vi.fn();
  const render = renderWithState(() => SensorListCard({
    sensors, pairs, assessments: assessAll(state.map, pairs), selectedId: sensor.id,
    onSelect: noop, onAdd: noop, onRemove,
  }));
  const tree = render();
  const focus = { next: vi.fn(), previous: vi.fn(), add: vi.fn() };
  const currentTarget = {
    closest: (selector: string) => selector === 'li'
      ? {
        nextElementSibling: target === 'previous' || target === 'add' ? null : { querySelector: () => ({ focus: focus.next }) },
        previousElementSibling: target === 'add' ? null : { querySelector: () => ({ focus: focus.previous }) },
      }
      : { querySelector: () => ({ focus: focus.add }) },
  };
  vi.stubGlobal('window', { confirm: () => target !== 'cancel' });
  try {
    const remove = findElement<ComponentProps<'button'>>(tree, el => el.props['aria-label'] === `Delete ${sensor.name}`)!;
    remove.props.onClick!({ currentTarget } as never);
    if (target === 'cancel') {
      expect(onRemove).not.toHaveBeenCalled();
    } else {
      expect(onRemove).toHaveBeenCalledWith(sensor.id);
    }
    for (const [destination, moveFocus] of Object.entries(focus)) {
      expect(moveFocus).toHaveBeenCalledTimes(destination === target ? 1 : 0);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('Placements and sweep views', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    sweepView.current = 'calculator';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function setup(view: 'placement' | 'distance' | 'gain', state: AppState) {
    const localStorage = { getItem: () => JSON.stringify(state), setItem: vi.fn() };
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: vi.fn() }, addEventListener: noop });
    vi.stubGlobal('document', { addEventListener: noop, createElement: () => ({ click: noop }) });
    sweepView.current = view;
    let app: ReactNode;
    let panel: ReactNode;
    function Probe() {
      app = App();
      const child = findElement<{ state: AppState; setState: unknown }>(app, element => 'setState' in element.props)!;
      panel = (child.type as (props: typeof child.props) => ReactNode)(child.props);
      return null;
    }
    const render = renderWithState(() => {
      renderToStaticMarkup(<Probe />);
      return panel;
    }, true);
    return {
      render,
      exportButton: () => findElement<ComponentProps<'button'>>(app, element => element.props['aria-label'] === 'Export scenario')!.props,
    };
  }

  it('uses compact sticky column hooks and gives placement inputs their column and row names', () => {
    const state = freshDefaultState();
    const { render } = setup('placement', state);
    const html = renderToStaticMarkup(render());
    expect(html).toContain('<caption>Received-power rank (1 = strongest)</caption>');
    expect(html).toMatch(/<th[^>]*class="placement-rank"[^>]*title="Received-power rank \(1 = strongest\)">Rank<\/th>/);
    expect(html).toMatch(/<th[^>]*class="placement-scenario"[^>]*>Scenario<\/th>/);
    expect(html).toContain('<td class="placement-rank">');
    expect(html).toMatch(/<td class="placement-scenario"><textarea[^>]*aria-label="Scenario name for Tower sector A"[^>]*>Tower sector A<\/textarea>/);
    expect(html).toContain('aria-label="Tx gain (dBi) for Rooftop direct LOS"');
    expect(html).toContain('aria-label="Distance (m) for Rooftop alternate"');
    expect(html).toContain('>Tx gain (dBi)</th>');
    expect(styles).toMatch(/\.placement-table \.placement-rank, \.placement-table \.placement-scenario\s*\{[^}]*position: sticky/);
    expect(styles).toMatch(/\.placement-table \.placement-scenario\s*\{\s*left: var\(--placement-rank-width\)/);
  });

  it('sorts valid rows by received-power rank, keeps order during editing, and exports saved order', async () => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const [strong, weak, invalid] = state.placements;
    state.placements = [{ ...invalid, distanceM: 0 }, weak, strong];
    const { render, exportButton } = setup('placement', state);
    const body = () => findElement<ComponentProps<'tbody'>>(render(), element => element.type === 'tbody')!.props;
    const order = () => Children.toArray(body().children).map(row =>
      findElement<ComponentProps<'textarea'>>(row, el => el.type === 'textarea')!.props.value);

    expect(order()).toEqual([invalid.name, weak.name, strong.name]);
    const toggle = findElement<ComponentProps<typeof Toggle>>(render(), element => element.type === Toggle)!;
    expect(toggle.props.label).toBe('Sort by received-power rank');
    toggle.props.onChange(true);
    expect(order()).toEqual([strong.name, weak.name, invalid.name]);
    expect(window.localStorage.setItem).toHaveBeenCalledWith('friis-rf:pref:sortPlacementsByRank', 'true');

    body().onFocus!({} as never);
    const distance = findElement<ComponentProps<'input'>>(render(), element => element.props['aria-label'] === `Distance (m) for ${strong.name}`)!;
    distance.props.onChange!({ target: { value: '20000' } } as never);
    expect(order()).toEqual([strong.name, weak.name, invalid.name]);
    body().onBlur!({ currentTarget: { contains: () => true }, relatedTarget: {} } as never);
    expect(order()).toEqual([strong.name, weak.name, invalid.name]);
    body().onBlur!({ currentTarget: { contains: () => false }, relatedTarget: null } as never);
    expect(order()).toEqual([weak.name, strong.name, invalid.name]);

    const download = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:scenario');
    exportButton().onClick!({} as never);
    const blob = download.mock.calls[0][0];
    expect(blob).toBeInstanceOf(Blob);
    const saved = JSON.parse(await (blob as Blob).text()) as AppState;
    expect(saved.placements).toEqual([state.placements[0], weak, { ...strong, distanceM: 20000 }]);
    expect(Object.keys(saved).sort()).toEqual(Object.keys(state).sort());
  });

  it('distinguishes all gain curves by stroke and includes every chart sample in the table', () => {
    const { render } = setup('gain', freshDefaultState());
    const { chart, table } = findElement<{
      chart: ReactElement<ComponentProps<typeof SweepChart>>;
      table: ReactElement<{ rows: string[][] }>;
    }>(render(), element => 'chart' in element.props)!.props;
    const { datasets, labels } = chart.props.data;
    const curves = datasets.slice(0, 3);
    expect(new Set(curves.map(curve => String(curve.borderDash ?? []))).size).toBe(3);
    expect(table.props.rows).toHaveLength(31);
    expect(table.props.rows.map(row => row.slice(0, 4))).toEqual(labels!.map((gain, index) =>
      [gain as number, ...curves.map(curve => curve.data[index] as number)].map(value => formatNumber(value))));
  });

  it.each(['distance', 'gain'] as const)('shows styled reference levels and matching preview headers on the %s sweep', view => {
    const state = freshDefaultState();
    state.map.sensors = [];
    const manual = state.calculator!.standalone!;
    manual.objective = 'avoidance';
    Object.assign(manual.inputs, { sensitivityDbm: -85, fadeMarginTargetDb: 15, interferenceThresholdDbm: -90 });
    manual.protectionMarginDb = 6;
    const { render } = setup(view, state);
    const layout = findElement<{ chart: ReactElement<ComponentProps<typeof SweepChart>>; table: ReactElement<{ headers: string[]; rows: string[][] }> }>(render(), element => 'chart' in element.props)!;
    const { chart, table } = layout.props;
    const data = chart.props.data;
    const references = data.datasets.slice(view === 'gain' ? 3 : 1);
    expect(references.map(dataset => [dataset.label, dataset.data[0]])).toEqual([
      ['Receiver sensitivity', -85], ['Required level', -70], ['Interference threshold', -90], ['Protected limit', -96],
    ]);
    for (const dataset of references) {
      expect(dataset.data).toEqual(data.labels!.map(() => dataset.data[0]));
    }
    expect(new Set(references.map(dataset => String(dataset.borderDash))).size).toBe(references.length);
    expect(new Set(data.datasets.map(dataset => dataset.borderColor)).size).toBe(data.datasets.length);
    expect(table.props.headers.slice(-4)).toEqual(references.map(dataset => `${dataset.label} (dBm)`));
    expect(table.props.rows[0].slice(-4)).toEqual(['-85.00', '-70.00', '-90.00', '-96.00']);

    const legendOptions = SweepChart(chart.props).props.options.plugins.legend.labels;
    const defaultLegendItems = data.datasets.map((dataset, datasetIndex) => ({ text: dataset.label!, datasetIndex }));
    vi.spyOn(Chart.defaults.plugins.legend.labels, 'generateLabels').mockReturnValue(defaultLegendItems);
    const legendItems: LegendItem[] = legendOptions.generateLabels({} as Chart);
    expect(legendItems.map(item => item.text)).toEqual(data.datasets.map(dataset => dataset.label));
    expect(legendItems.slice(-4).map(item => item.lineDash)).toEqual(references.map(dataset => dataset.borderDash));
  });
});

it('keeps the widest interference matrix inside the focusable drawer scroll panel', () => {
  const state = freshDefaultState();
  const [tx, rx] = state.map.sensors;
  const receivers = Array.from({ length: 11 }, (_, index) => ({ ...rx, id: `rx-${index}`, name: `Receiver ${index + 1}` }));
  state.map.sensors = [tx, ...receivers];
  state.map.selectedId = tx.id;
  state.map.useTerrainElevation = false;
  const pairs = evaluatePairs(state.map, state.inputs, flat);
  vi.stubGlobal('window', { localStorage: { getItem: () => '"matrix"' } });
  try {
    const html = renderToStaticMarkup(<LinkBudgetDrawer state={state} pairs={pairs} assessments={assessAll(state.map, pairs)}
      groundAt={flat} onEdit={() => undefined} open onToggle={noop} pin={null} onPin={noop} size={null} onResize={noop} />);
    const panel = html.match(/<div[^>]*id="drawer-panel-matrix"[^>]*>[\s\S]*?<\/table>/)?.[0] ?? '';
    expect(panel).toMatch(/role="tabpanel"[^>]*class="drawer-matrix-panel"[^>]*tabindex="0"/);
    expect(panel.match(/scope="col"/g)).toHaveLength(12);
    expect(panel).toContain('>Receiver 11</th>');
    const rule = styles.match(/\.drawer-matrix-panel\s*\{([^}]+)\}/)?.[1];
    expect(rule).toContain('overflow: auto');
    expect(rule).toContain('max-width: 100%');
    expect(styles).toMatch(/\.interference-matrix table\s*\{[^}]*width: max-content/);
  } finally {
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
      profileSource={profileSource} objective={state.linkObjective} setObjective={noop} setState={noop} setInput={noop} editInput={noop} />);
  };
  expect(render()).toContain('Loading path data. Results may change.');
  ready = true;
  expect(render()).not.toContain('Loading path data. Results may change.');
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
