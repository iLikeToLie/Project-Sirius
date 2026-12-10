import { DEFAULT_CALCULATOR } from '../../data/defaults';
import type { activeLinkDetails } from '../../lib/activeLink';
import { centreMhz } from '../../lib/isolation';
import type { CalculatorChannelSettings } from '../../types';
import { RejectionMaskEditor } from '../RejectionMaskEditor';
import { CommitField, Toggle } from '../ui';
import { ReadOnlyField } from './CalculatorInputs';

const polarizations = ['V', 'H', 'RHCP', 'LHCP'] as const;

export function CalculatorChannel({ link, channel = DEFAULT_CALCULATOR.channel, rejectionModel, xpdDb, update }: {
  link: ReturnType<typeof activeLinkDetails>;
  channel?: CalculatorChannelSettings;
  rejectionModel: CalculatorChannelSettings['rejectionModel'];
  xpdDb: number;
  update: (channel: CalculatorChannelSettings) => void;
}) {
  const { pair, inputs, sharedFrequencyGhz } = link;
  const sharedInputs = { ...inputs, frequencyGhz: sharedFrequencyGhz };
  const operatingMhz = sharedFrequencyGhz * 1000;
  const patch = (change: Partial<CalculatorChannelSettings>): undefined => {
    update({ ...channel, ...change });
    return undefined;
  };
  const rows: (readonly [label: string, value: string, unit?: string, wrap?: boolean])[] | null = pair && [
    ['Tx centre', String(centreMhz(pair.tx, sharedInputs)), 'MHz'],
    ['Tx bandwidth', String(pair.tx.bandwidthMhz), 'MHz'],
    ['Rx centre', String(centreMhz(pair.rx, sharedInputs)), 'MHz'],
    ['Rx bandwidth', String(pair.rx.bandwidthMhz), 'MHz'],
    ['Rejection model', rejectionModel === 'simple' ? 'Single ACR value' : 'Stepped mask'],
    ...(rejectionModel === 'simple'
      ? [['Adjacent-channel rejection (ACR)', String(pair.rx.acrDb), 'dB'] as const]
      : pair.rx.rejectionMask.map(({ offsetMhz, rejectionDb }, index) => [`Mask step ${index + 1}`, `${offsetMhz} MHz → ${rejectionDb} dB`, undefined, true] as const)),
    ['Tx polarization', pair.tx.polarization],
    ['Rx polarization', pair.rx.polarization],
    ['XPD', String(xpdDb), 'dB'],
  ];

  return <div className="form-section">
    <h3>Channel and polarization</h3>
    {rows ? <>
      <p className="muted">Set in the Link workspace</p>
      <div className="form-grid four">
        {rows.map(([label, value, unit, wrap]) => wrap
          ? <div className="field" key={label}><span>{label}</span><div className="field-readout">{value}</div></div>
          : <ReadOnlyField key={label} label={label} value={value} unit={unit} />)}
      </div>
    </> : <>
      <Toggle label="Apply channel and polarization losses" checked={channel.enabled} onChange={enabled => patch({ enabled })} />
      {channel.enabled && <div className="form-grid">
        <p className="muted">Operating frequency sets free-space path loss. Channel centres are used for frequency rejection.</p>
        {(['tx', 'rx'] as const).map(role => {
          const label = role === 'tx' ? 'Tx' : 'Rx';
          const centreKey = `${role}CentreMhz` as const;
          const bandwidthKey = `${role}BandwidthMhz` as const;
          const polarizationKey = `${role}Polarization` as const;
          const centre = channel[centreKey];
          return <div className="form-grid four" key={role}>
            <Toggle label={`${label} uses operating frequency`} checked={centre === 'default'}
              onChange={checked => patch({ [centreKey]: checked ? 'default' : operatingMhz })} />
            <CommitField preservePrecision label={`${label} centre`} unit="MHz" value={centre === 'default' ? operatingMhz : centre}
              disabled={centre === 'default'} onCommit={value => value <= 0 ? 'Enter a positive centre frequency.' : patch({ [centreKey]: value })} />
            <CommitField preservePrecision label={`${label} channel bandwidth`} unit="MHz" value={channel[bandwidthKey]}
              onCommit={value => value <= 0 ? 'Enter a positive bandwidth.' : patch({ [bandwidthKey]: value })} />
            <label className="field"><span>{label} polarization</span>
              <select value={channel[polarizationKey]} onChange={event => patch({ [polarizationKey]: event.target.value as CalculatorChannelSettings['txPolarization'] })}>
                {polarizations.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>;
        })}
        <div className="form-grid two">
          <label className="field"><span>Rejection model</span>
            <select value={channel.rejectionModel} onChange={event => patch({ rejectionModel: event.target.value === 'mask' ? 'mask' : 'simple' })}>
              <option value="simple">Single ACR value</option>
              <option value="mask">Stepped mask</option>
            </select>
          </label>
          {channel.rejectionModel === 'simple' && <CommitField preservePrecision label="Adjacent-channel rejection (ACR)" unit="dB" value={channel.acrDb} onCommit={value => value < 0 ? 'ACR cannot be negative.' : patch({ acrDb: value })} />}
        </div>
        {channel.rejectionModel === 'mask' && <RejectionMaskEditor preservePrecision mask={channel.rejectionMask} onChange={rejectionMask => patch({ rejectionMask })} />}
        <div className="form-grid two">
          <CommitField preservePrecision label="Cross-polar discrimination (XPD)" unit="dB" value={channel.xpdDb} onCommit={value => value < 0 ? 'XPD cannot be negative.' : patch({ xpdDb: value })} />
        </div>
      </div>}
    </>}
  </div>;
}
