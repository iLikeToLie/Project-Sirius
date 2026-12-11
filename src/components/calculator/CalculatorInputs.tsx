import type { activeLinkDetails } from '../../lib/activeLink';
import type { calculatorDetails } from '../../lib/calculatorExtras';
import { formatNumber } from '../../lib/rf';
import type { CalculatorModelSettings, LinkInputs } from '../../types';
import { CommitField, NumberField, Toggle } from '../ui';

type SettingsProps = {
  settings: CalculatorModelSettings;
  updateSettings: (settings: Partial<CalculatorModelSettings>) => void;
};

const linkNote = 'Set in the Link workspace';
const receiverReading = (value: number) => Number.isFinite(value) ? formatNumber(value, 2) : 'Unavailable';

export function ReadOnlyField({ label, value, unit = '', note }: { label: string; value: string; unit?: string; note?: string }) {
  return <label className="field field-readonly">
    <span>{label}</span>
    <div className="input-with-unit"><input type="text" readOnly value={value} /><b>{unit}</b></div>
    {note && <small>{note}</small>}
  </label>;
}

export function ReceiverSection({ link, details, settings, setInput, updateSettings, updateNoiseFigure }: SettingsProps & {
  link: ReturnType<typeof activeLinkDetails>;
  details: ReturnType<typeof calculatorDetails>;
  setInput: <K extends keyof LinkInputs>(key: K, value: LinkInputs[K]) => void;
  updateNoiseFigure: (value: number) => void;
}) {
  const linked = Boolean(link.pair);
  return (
    <div className="form-section">
      <h3>Receiver</h3>
      <div className="form-grid four">
        <NumberField label="Receiver sensitivity" value={link.inputs.sensitivityDbm} unit="dBm" onChange={(value) => setInput('sensitivityDbm', value)} />
        <NumberField label="Interference threshold" value={link.inputs.interferenceThresholdDbm} unit="dBm" onChange={(value) => setInput('interferenceThresholdDbm', value)} />
        {linked ? <ReadOnlyField label="Receiver protection margin" value={receiverReading(details.protectionMarginDb)} unit="dB" note={linkNote} /> : <CommitField preservePrecision label="Protection margin" value={settings.protectionMarginDb} unit="dB" onCommit={value => { if (value < 0) return 'Enter a nonnegative margin.'; updateSettings({ protectionMarginDb: value }); }} />}
        {linked ? <ReadOnlyField label="Receiver bandwidth" value={receiverReading(details.bandwidthMhz)} unit="MHz" note={linkNote} /> : settings.channel?.enabled
          ? <ReadOnlyField label="Rx bandwidth" value={receiverReading(details.bandwidthMhz)} unit="MHz" note="(from Channel and polarization)" />
          : <CommitField preservePrecision label="Rx bandwidth" value={settings.bandwidthMhz} unit="MHz" onCommit={value => { if (value <= 0) return 'Enter a bandwidth greater than zero.'; updateSettings({ bandwidthMhz: value }); }} />}
        <CommitField preservePrecision label="Rx noise figure" value={details.noiseFigureDb} unit="dB" onCommit={value => { if (value < 0) return 'Enter a nonnegative noise figure.'; updateNoiseFigure(value); }} />
      </div>
    </div>
  );
}

export function LimitsSection({ settings, updateSettings }: SettingsProps) {
  return (
    <div className="form-section">
      <h3>Limits</h3>
      <Toggle label="Check EIRP limit" checked={settings.eirpLimitEnabled} onChange={eirpLimitEnabled => updateSettings({ eirpLimitEnabled })} />
      {settings.eirpLimitEnabled && <div className="form-grid four">
        <CommitField preservePrecision label="EIRP limit" value={settings.eirpLimitDbm} unit="dBm" onCommit={value => { updateSettings({ eirpLimitDbm: value }); return undefined; }} />
      </div>}
    </div>
  );
}
