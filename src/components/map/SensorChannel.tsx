import type { MapScenario, Sensor } from '../../types';
import { RejectionMaskEditor } from '../RejectionMaskEditor';
import { CommitField } from '../ui';

export function SensorChannel({ sensor, model, defaultFrequencyGhz, onChange }: {
  sensor: Sensor; model: MapScenario['rejectionModel']; defaultFrequencyGhz: number;
  onChange: (patch: Partial<Sensor>) => string | undefined;
}) {
  const frequency = sensor.frequencyGhz === 'default' ? defaultFrequencyGhz : sensor.frequencyGhz;
  return <fieldset className="sensor-channel">
    <legend>Channel</legend>
    <label className="switch"><input type="checkbox" checked={sensor.frequencyGhz === 'default'} onChange={e => onChange({ frequencyGhz: e.target.checked ? 'default' : frequency })} />Use scenario default</label>
    <div className="form-grid two">
      <CommitField label="Channel frequency" unit="MHz" value={frequency * 1000} preservePrecision disabled={sensor.frequencyGhz === 'default'} onCommit={v => v <= 0 ? 'Frequency must be positive.' : onChange({ frequencyGhz: v / 1000 })} />
      <CommitField label="Channel bandwidth" unit="MHz" value={sensor.bandwidthMhz} preservePrecision onCommit={v => v <= 0 ? 'Bandwidth must be positive.' : onChange({ bandwidthMhz: v })} />
      {sensor.role === 'rx' && model === 'simple' && <CommitField label="Adjacent-channel rejection (ACR)" unit="dB" value={sensor.acrDb} onCommit={v => v < 0 ? 'ACR cannot be negative.' : onChange({ acrDb: v })} />}
    </div>
    {sensor.role === 'rx' && model === 'mask' && <RejectionMaskEditor mask={sensor.rejectionMask} onChange={rejectionMask => onChange({ rejectionMask })} />}
    <p className="field-note">Overlapping channels use the fraction of transmitter bandwidth received. Leakage outside the overlapping band is ignored. Disjoint channels use the receiver’s {model === 'simple' ? 'ACR' : 'stepped mask'}.</p>
  </fieldset>;
}
