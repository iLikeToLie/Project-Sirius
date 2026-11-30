import { DEFAULT_CALCULATOR } from '../../data/defaults';
import type { activeLinkDetails } from '../../lib/activeLink';
import { centreMhz } from '../../lib/isolation';
import type { CalculatorChannelSettings } from '../../types';
import { RejectionMaskEditor } from '../RejectionMaskEditor';
import { CommitField } from '../ui';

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
  const rows = pair && [
    ['Tx centre', `${centreMhz(pair.tx, sharedInputs)} MHz`],
    ['Tx bandwidth', `${pair.tx.bandwidthMhz} MHz`],
    ['Rx centre', `${centreMhz(pair.rx, sharedInputs)} MHz`],
    ['Rx bandwidth', `${pair.rx.bandwidthMhz} MHz`],
    ['Rejection model', rejectionModel === 'simple' ? 'Simple (ACR)' : 'Stepped mask'],
    ...(rejectionModel === 'simple'
      ? [['Adjacent-channel rejection (ACR)', `${pair.rx.acrDb} dB`]]
      : pair.rx.rejectionMask.map(({ offsetMhz, rejectionDb }, index) => [`Mask step ${index + 1}`, `${offsetMhz} MHz → ${rejectionDb} dB`])),
    ['Tx polarization', pair.tx.polarization],
    ['Rx polarization', pair.rx.polarization],
    ['XPD', `${xpdDb} dB`],
  ];

  return <details>
    <summary>Channel and polarization</summary>
    <div className="calculator-detail-content">
      {rows ? <>
        <p className="muted">Set in the Link workspace</p>
        <dl className="calculator-readouts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </> : <>
        <label className="calculator-limit-toggle"><input type="checkbox" checked={channel.enabled} onChange={event => patch({ enabled: event.target.checked })} /> Apply channel and polarization losses</label>
        {channel.enabled && <>
          <p className="muted">Operating frequency sets free-space path loss. Channel centres are used for frequency rejection.</p>
          <div className="form-grid two">
            {(['tx', 'rx'] as const).map(role => {
              const label = role === 'tx' ? 'Tx' : 'Rx';
              const centreKey = `${role}CentreMhz` as const;
              const bandwidthKey = `${role}BandwidthMhz` as const;
              const polarizationKey = `${role}Polarization` as const;
              const centre = channel[centreKey];
              return <div className="calculator-detail-content" key={role}>
                <label className="calculator-limit-toggle"><input type="checkbox" checked={centre === 'default'}
                  onChange={event => patch({ [centreKey]: event.target.checked ? 'default' : operatingMhz })} /> {label} uses operating frequency</label>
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
          </div>
          <label className="field"><span>Rejection model</span>
            <select value={channel.rejectionModel} onChange={event => patch({ rejectionModel: event.target.value === 'mask' ? 'mask' : 'simple' })}>
              <option value="simple">Simple (ACR)</option>
              <option value="mask">Stepped mask</option>
            </select>
          </label>
          {channel.rejectionModel === 'simple'
            ? <CommitField preservePrecision label="Adjacent-channel rejection (ACR)" unit="dB" value={channel.acrDb} onCommit={value => value < 0 ? 'ACR cannot be negative.' : patch({ acrDb: value })} />
            : <RejectionMaskEditor preservePrecision mask={channel.rejectionMask} onChange={rejectionMask => patch({ rejectionMask })} />}
          <CommitField preservePrecision label="Cross-polar discrimination (XPD)" unit="dB" value={channel.xpdDb} onCommit={value => value < 0 ? 'XPD cannot be negative.' : patch({ xpdDb: value })} />
        </>}
      </>}
    </div>
  </details>;
}
