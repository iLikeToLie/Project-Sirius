import { afterEach, expect, it, vi } from 'vitest';
import { computeZones } from '../lib/zones';
import type { FieldRequest } from '../workers/fieldWorker';
import { useZoneWorker } from './useFieldWorker';

const hooks = vi.hoisted(() => ({ slots: [] as unknown[], index: 0, effects: [] as (() => void)[] }));
vi.mock('react', () => ({
  useState(initial: unknown) {
    const slot = hooks.index++;
    if (!(slot in hooks.slots)) hooks.slots[slot] = initial;
    return [hooks.slots[slot], (value: unknown) => {
      hooks.slots[slot] = typeof value === 'function' ? value(hooks.slots[slot]) : value;
    }];
  },
  useRef(initial: unknown) {
    return hooks.slots[hooks.index++] ??= { current: initial };
  },
  useEffect(effect: () => void, deps: unknown[]) {
    const slot = hooks.index++;
    const previous = hooks.slots[slot] as unknown[] | undefined;
    if (!previous || deps.some((value, i) => value !== previous[i])) hooks.effects.push(effect);
    hooks.slots[slot] = deps;
  },
}));

afterEach(() => vi.unstubAllGlobals());

it('keeps the previous range while refining, hides it after failure and shows the retried result', () => {
  const workers: MockWorker[] = [];
  class MockWorker {
    onmessage?: (event: { data: ReturnType<typeof computeZones> }) => void;
    onerror?: () => void;
    postMessage = vi.fn<(request: FieldRequest) => void>();
    terminate = vi.fn();
    constructor() { workers.push(this); }
    complete() {
      const request = this.postMessage.mock.lastCall![0];
      if (request.kind !== 'zones') throw new Error('Expected a zones request');
      const data = computeZones(request);
      this.onmessage?.({ data });
      return data;
    }
  }
  let frame: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('Worker', MockWorker);

  const request = {
    ground: { x0: 0, y0: 0, dx: 10, dy: 10, cols: 1, rows: 1, values: new Float64Array(4) },
    tx: { xM: 0, yM: 0, elevationM: 0 }, rxAglM: 0,
    slant: { sensitivityM: 30, requiredM: 20, interferenceM: 10 },
  };
  const render = (key: string) => {
    hooks.index = 0;
    const output = useZoneWorker({ ...request, tx: { ...request.tx, xM: key === 'A' ? 0 : 10 } }, key);
    hooks.effects.splice(0).forEach(effect => effect());
    return output;
  };

  render('A');
  frame!(0);
  const resultA = workers[0].complete();
  expect(render('A')).toMatchObject({ result: resultA, resultKey: 'A', refining: false, failed: false });

  render('B');
  frame!(0);
  expect(render('B')).toMatchObject({ result: resultA, resultKey: 'A', refining: true, failed: false });
  workers[0].onerror!();
  const failed = render('B');
  expect(failed).toMatchObject({ result: null, refining: false, failed: true });
  expect(failed.resultKey).toBeUndefined();

  failed.retry();
  render('B');
  frame!(0);
  const resultB = workers[1].complete();
  expect(render('B')).toMatchObject({ result: resultB, resultKey: 'B', refining: false, failed: false });
});
