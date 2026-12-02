import type { RejectionStep } from '../types';
import { isRejectionMask } from '../lib/isolation';
import { CommitField } from './ui';

export function RejectionMaskEditor({ mask, onChange, preservePrecision }: { mask: RejectionStep[]; preservePrecision?: boolean; onChange: (mask: RejectionStep[]) => string | undefined }) {
  const updateMask = (mask: RejectionStep[]) => !isRejectionMask(mask)
    ? 'Use 1–4 steps with positive, increasing offsets and non-negative, non-decreasing rejection.'
    : onChange(mask);
  const stepEdit = (i: number, key: keyof RejectionStep, value: number) => updateMask(mask.map((s, j) => j === i ? { ...s, [key]: value } : s));
  return <div aria-label="Rejection mask">
    <p className="field-note">Offset = absolute separation between the Tx and Rx channel centres (MHz). Overlapping channels use in-band overlap instead; below the first offset, the first rejection applies.</p>
    {mask.map((step, i) => <div key={i} className="mask-step">
      <div className="form-grid two">
        <CommitField preservePrecision={preservePrecision} label={`Offset ${i + 1}`} unit="MHz" value={step.offsetMhz} onCommit={v => stepEdit(i, 'offsetMhz', v)} />
        <CommitField preservePrecision={preservePrecision} label={`Rejection ${i + 1}`} unit="dB" value={step.rejectionDb} onCommit={v => stepEdit(i, 'rejectionDb', v)} />
      </div>
      <button type="button" className="ghost" aria-label={`Remove mask step ${i + 1}`} disabled={mask.length <= 1} onClick={() => updateMask(mask.filter((_, j) => j !== i))}>Remove step</button>
    </div>)}
    <button type="button" className="ghost" disabled={mask.length >= 4} onClick={() => {
      const last = mask.at(-1)!;
      updateMask([...mask, { offsetMhz: last.offsetMhz + 20, rejectionDb: last.rejectionDb }]);
    }}>Add mask step</button>
  </div>;
}
