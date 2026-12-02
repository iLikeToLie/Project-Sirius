import { useEffect, useRef, useState } from 'react';
import { computeCoverage, type CoverageRequest, type CoverageResult } from '../lib/coverage';
import { computeMultiField, type MultiFieldRequest, type MultiFieldResult } from '../lib/multiField';
import { computeZones, type ZoneRequest, type ZoneResult } from '../lib/zones';
import type { FieldRequest } from '../workers/fieldWorker';

type FieldJob = { request: FieldRequest; key: string };

/** One running request plus one replaceable pending request; stale jobs never paint. */
function useFieldWorker<T extends ZoneResult | CoverageResult | MultiFieldResult>(request: Omit<FieldRequest, 'jobId'> | null, key: string) {
  const [completed, setCompleted] = useState<{ value: T; key: string } | null>(null);
  const runningKey = useRef(key);
  const [refining, setRefining] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0), busy = useRef(false);
  const pending = useRef<FieldJob | null>(null);
  const requestRef = useRef(request); requestRef.current = request;
  const dispatch = useRef<(job: FieldJob) => void>(() => {});
  dispatch.current = ({ request: req, key: jobKey }) => {
    runningKey.current = jobKey;
    setFailed(false);
    setRefining(true);
    const fail = () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      busy.current = false;
      // Retry and key changes both schedule a fresh job from the current request.
      pending.current = null;
      setRefining(false);
      setFailed(true);
    };
    try {
      if (typeof Worker === 'undefined') {
        const out = req.kind === 'multi' ? computeMultiField(req) : req.kind === 'coverage' ? computeCoverage(req) : computeZones(req);
        if (out.jobId === jobRef.current) { setCompleted({ value: out as T, key: jobKey }); setRefining(false); }
        return;
      }
      if (!workerRef.current) {
        const worker = new Worker(new URL('../workers/fieldWorker.ts', import.meta.url), { type: 'module' });
        workerRef.current = worker;
        worker.onmessage = (event: MessageEvent<T>) => {
          if (workerRef.current !== worker) return;
          busy.current = false;
          if (event.data.jobId === jobRef.current) { setCompleted({ value: event.data, key: runningKey.current }); setRefining(false); }
          const next = pending.current; pending.current = null;
          if (next?.request.jobId === jobRef.current) dispatch.current(next);
        };
        worker.onerror = () => { if (workerRef.current === worker) fail(); };
      }
      busy.current = true;
      workerRef.current.postMessage(req);
    } catch {
      fail();
    }
  };
  useEffect(() => () => {
    workerRef.current?.terminate(); workerRef.current = null; busy.current = false; pending.current = null;
  }, []);
  useEffect(() => {
    const jobId = ++jobRef.current;
    pending.current = null;
    setFailed(false);
    const current = requestRef.current;
    if (!current) { setCompleted(null); setRefining(false); return; }
    setRefining(true);
    const frame = requestAnimationFrame(() => {
      const job = { request: { ...current, jobId } as FieldRequest, key };
      if (busy.current) pending.current = job;
      else dispatch.current(job);
    });
    return () => cancelAnimationFrame(frame);
  }, [key, attempt]);
  const visible = failed && completed?.key !== key ? null : completed;
  return {
    result: visible?.value ?? null, resultKey: visible?.key, refining,
    failed: failed && request !== null, retry: () => setAttempt(value => value + 1),
  };
}
export function useZoneWorker(request: Omit<ZoneRequest, 'jobId'> | null, key: string) {
  return useFieldWorker<ZoneResult>(request ? { ...request, kind: 'zones' } : null, key);
}
export function useCoverageWorker(request: Omit<CoverageRequest, 'jobId'> | null, key: string) {
  return useFieldWorker<CoverageResult>(request ? { ...request, kind: 'coverage' } : null, key);
}
export function useMultiFieldWorker(request: Omit<MultiFieldRequest, 'jobId'> | null, key: string) {
  return useFieldWorker<MultiFieldResult>(request ? { ...request, kind: 'multi' } : null, key);
}
