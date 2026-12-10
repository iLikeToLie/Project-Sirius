import { useEffect, useRef, useState } from 'react';
import type { ScreeningStatus } from '../types';
import type { Clearance } from '../lib/propagation';

/** Plain words for a path's clearance, for display. */
export const clearanceText = (clearance: Clearance | 'unknown', freeSpace = false): string =>
  clearance === 'los' ? 'Clear line of sight'
    : clearance === 'fresnel' ? 'Under 60% Fresnel clearance'
      : clearance === 'obstructed' ? 'Line of sight blocked'
        : freeSpace ? 'Free-space model (clearance not checked)' : 'Clearance unknown';

/** `pending`: path data is still loading, so an invalid result means "not ready yet" rather than bad input. */
export function StatusBadge({ status, pending = false }: { status: ScreeningStatus; pending?: boolean }) {
  return <span className={`status status-${status.toLowerCase().replaceAll(' ', '-')}`}>{pending && status === 'Invalid input' ? 'Waiting for data' : status}</span>;
}

export function statusTone(status: ScreeningStatus): 'good' | 'safe' | 'warning' | 'danger' | 'neutral' {
  if (status === 'Acceptable link') return 'good';
  if (status === 'Below interference threshold') return 'safe';
  if (status === 'Weak link' || status === 'Marginal interference') return 'warning';
  if (status === 'Invalid input') return 'neutral';
  return 'danger';
}

export function NumberField({ label, value, unit, onChange, min, step = 'any', help, readOnly }: {
  label: string; value: number; unit: string; onChange: (value: number) => void | string; min?: number; step?: number | 'any'; help?: string; readOnly?: boolean;
}) {
  const [error, setError] = useState('');
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-with-unit">
        <input type="number" value={Number.isFinite(value) ? value : ''} min={min} step={step} readOnly={readOnly} aria-invalid={!readOnly && error ? true : undefined} onChange={(event) => setError(onChange(event.target.value === '' ? NaN : Number(event.target.value)) ?? '')} />
        <b>{unit}</b>
      </div>
      {!readOnly && error ? <small className="field-error" role="alert">{error}</small> : help && <small>{help}</small>}
    </label>
  );
}

type MetricProps = { label: string; value: string; unit: string; note?: string };

export function Metric(props: MetricProps) {
  return <ReadoutTile {...props} />;
}

export function ReadoutTile({ label, value, unit, note, tone }: MetricProps & {
  tone?: 'good' | 'warning' | 'danger' | 'safe';
}) {
  return (
    <div className={tone ? `metric metric-tone-${tone}` : 'metric'}>
      <span>{label}</span>
      <strong>{value} <small>{unit}</small></strong>
      {note && <p>{note}</p>}
    </div>
  );
}

export function Toggle({ label, checked, onChange, disabled }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** A numeric field that validates and commits on Enter or blur, so partial typing never moves anything. */
export function CommitField({ label, value, unit, onCommit, help, disabled, ariaLabel, preservePrecision, decimals = 2 }: {
  label: string; value: number; unit: string; onCommit: (value: number) => string | undefined; help?: string; disabled?: boolean; ariaLabel?: string; preservePrecision?: boolean; decimals?: number;
}) {
  const [text, setText] = useState(String(value));
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const edited = useRef(false);
  const displayValue = Number.isFinite(value) ? String(preservePrecision ? value : Number(value.toFixed(decimals))) : '';
  useEffect(() => { if (!editing) setText(displayValue); }, [displayValue, editing]);
  const commit = () => {
    setEditing(false);
    if (!edited.current) return;
    edited.current = false;
    const parsed = text.trim() === '' ? NaN : Number(text);
    const message = Number.isFinite(parsed) ? onCommit(parsed) : 'Enter a number.';
    setError(message ?? '');
    if (message) setText(displayValue);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <div className="input-with-unit">
        <input
          type="text" inputMode="decimal" aria-label={ariaLabel} value={text} disabled={disabled} aria-invalid={error ? true : undefined}
          onFocus={() => setEditing(true)}
          onChange={(event) => { edited.current = true; setEditing(true); setText(event.target.value); }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); commit(); }
            if (event.key === 'Escape') { edited.current = false; setEditing(false); setText(displayValue); setError(''); }
          }}
        />
        <b>{unit}</b>
      </div>
      {error ? <small className="field-error" role="alert">{error}</small> : help && <small>{help}</small>}
    </label>
  );
}
