import { useRef, useState } from 'react';
import type { AppState, LinkObjective, StandaloneCalculator } from '../../types';
import type { activeLinkDetails } from '../../lib/activeLink';
import { applyPushChanges, buildPushChanges, canPull, pairName, pullSnapshot } from '../../lib/calculatorWorkspace';
import { ActivePathNotice, pathPending, type ProfileSource } from './CalculatorAnalysis';

type Props = {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  standalone: StandaloneCalculator;
  link: ReturnType<typeof activeLinkDetails>;
  objective: LinkObjective;
  profileSource: ProfileSource;
};

export function CalculatorWorkspace({ state, setState, standalone, link, objective, profileSource }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [moveRx, setMoveRx] = useState(false);
  const { pair } = link;
  const name = pair ? pairName(pair) : '';
  const source = standalone.source;
  const plan = open && pair ? buildPushChanges(state, pair, moveRx, profileSource.groundAt) : undefined;
  const candidatePair = plan?.candidate ? { tx: plan.tx, rx: plan.candidate } : plan?.searchPath ?? null;
  const reading = (value: number | string, unit: string) => typeof value === 'number' ? `${value} ${unit}` : value;

  return <section className="calculator-workspace" aria-label="Calculator workspace transfer">
    <div className="calculator-workspace-actions">
      <button className="ghost" type="button" disabled={!canPull(state.map, link, profileSource.groundAt)} onClick={() => {
        const pulledAt = new Date().toISOString();
        setState(current => pullSnapshot(current, link, objective, pulledAt, profileSource.groundAt));
      }}>Pull from workspace</button>
      <button className="ghost" type="button" disabled={!pair} onClick={() => {
        setMoveRx(false);
        setOpen(true);
        dialog.current?.showModal();
      }}>Push to workspace</button>
    </div>
    <ActivePathNotice pair={pair} source={profileSource} />
    {pair && !link.elevationKnown && !pathPending(pair, profileSource) && <p className="muted">Path data is unavailable for the workspace snapshot.</p>}
    {source && <p className="muted">Pulled from {source.pairName} on <time dateTime={source.pulledAt}>{new Date(source.pulledAt).toLocaleString()}</time></p>}
    <dialog ref={dialog} className="panel calculator-push-dialog" aria-labelledby="calculator-push-title" onClose={() => setOpen(false)}>
      <h2 id="calculator-push-title">Push to workspace</h2>
      <p>{name || 'No workspace pair selected'}</p>
      <label><input type="checkbox" checked={moveRx} onChange={event => setMoveRx(event.target.checked)} /> Move Rx along the bearing</label>
      {plan?.changes.length ? <ul>
        {plan.changes.map(({ label, before, after, unit }) => <li key={label}>{label} · {reading(before, unit)} → {reading(after, unit)}</li>)}
      </ul> : <p className="muted">No changes to apply.</p>}
      {plan?.notes.map(note => <p key={note} className="muted">{note}</p>)}
      <ActivePathNotice pair={candidatePair} source={profileSource} />
      {plan?.error && !pathPending(candidatePair, profileSource) && <p role="alert">{plan.error}</p>}
      <div className="calculator-workspace-actions">
        <button className="ghost" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="primary-button" type="button" disabled={!plan?.changes.length || Boolean(plan.error)} onClick={() => {
          if (!plan) return;
          setState(current => applyPushChanges(current, plan));
          dialog.current?.close();
        }}>Apply changes</button>
      </div>
    </dialog>
  </section>;
}
