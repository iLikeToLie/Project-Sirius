import { useEffect, useState, type ComponentProps } from 'react';
import type { CalculatorSettings, LinkObjective, MapScenario } from '../../types';
import { formatLinearPower, formatLinkBudget, type calculatorDetails, type powerUnits } from '../../lib/calculatorExtras';
import { formatNumber, type LinkResult } from '../../lib/rf';
import { CommitField, StatusBadge } from '../ui';
import { CalculatorChannel } from './CalculatorChannel';
import { CalculatorAnalysis } from './CalculatorAnalysis';

type Props = Pick<ComponentProps<typeof CalculatorAnalysis>, 'link' | 'editInput' | 'profileSource' | 'solveState'> & {
  result: LinkResult;
  details: ReturnType<typeof calculatorDetails>;
  objective: LinkObjective;
  settings: CalculatorSettings;
  channelModel: MapScenario['rejectionModel'];
  channelXpdDb: number;
  updateNoiseFigure: (value: number) => void;
  version: string;
  updateSettings: (settings: Partial<CalculatorSettings>) => void;
  applyThreshold: (value: number) => string | undefined;
};

const reading = (value: number, unit: string) => Number.isFinite(value) ? `${formatNumber(value)} ${unit}` : 'Unavailable';

function Readout({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function PowerReadout({ label, power }: { label: string; power: ReturnType<typeof powerUnits> }) {
  return <Readout label={label} value={Number.isFinite(power.dbm) ? `${reading(power.dbm, 'dBm')} · ${formatLinearPower(power.mw)} mW · ${formatLinearPower(power.w)} W` : 'Unavailable'} />;
}

export function LinkDetails({ link, editInput, profileSource, result, details, objective, settings, channelModel, channelXpdDb, solveState, updateNoiseFigure, version, updateSettings, applyThreshold }: Props) {
  const { inputs, pair } = link;
  const linked = Boolean(pair);
  const [inDb, setInDb] = useState(-6);
  const [applyError, setApplyError] = useState('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timeout = window.setTimeout(() => setCopyStatus('idle'), 2000);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  const copyBudget = async () => {
    setCopyStatus('copying');
    try {
      await navigator.clipboard.writeText(formatLinkBudget(inputs, result, details, objective, version));
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  const previewThresholdDbm = details.noiseFloorDbm + inDb;
  const headroom = details.eirpHeadroomDb;
  const eirpLimitStatus = headroom === null || !Number.isFinite(headroom) ? 'Unavailable' : headroom < 0 ? 'Over limit' : headroom > 0 ? 'Under limit' : 'At limit';

  return <section className="panel calculator-details" aria-labelledby="calculator-details-heading">
    <h3 id="calculator-details-heading">Link details</h3>
    <details open>
      <summary>Interference protection</summary>
      <div className="calculator-detail-content">
        <div className="calculator-verdict"><span>Interference verdict</span><StatusBadge status={details.secondaryVerdict} /></div>
        {linked ? <dl className="calculator-readouts"><Readout label="Receiver protection margin" value={reading(details.protectionMarginDb, 'dB')} /></dl> : <CommitField preservePrecision label="Protection margin" value={settings.protectionMarginDb} unit="dB" onCommit={value => { if (value < 0) return 'Enter a nonnegative margin.'; updateSettings({ protectionMarginDb: value }); }} />}
        <dl className="calculator-readouts"><Readout label="Raw interference threshold" value={reading(details.thresholdDbm, 'dBm')} /><Readout label="Protected limit" value={reading(details.protectedLimitDbm, 'dBm')} /><Readout label="Headroom to threshold" value={reading(details.thresholdHeadroomDb, 'dB')} /><Readout label="Headroom to protected limit" value={reading(details.protectedHeadroomDb, 'dB')} /></dl>
      </div>
    </details>
    <details>
      <summary>Loss breakdown</summary>
      <div className="calculator-detail-content">
        <b>{details.pairName}</b>
        <dl className="calculator-readouts">{details.losses.map(([label, loss]) => <Readout key={label} label={label} value={reading(loss, 'dB')} />)}<Readout label="Total system losses" value={reading(result.totalLossDb, 'dB')} /></dl>
      </div>
    </details>
    <details>
      <summary>Noise floor and SNR</summary>
      <div className="calculator-detail-content">
        {linked ? <dl className="calculator-readouts"><Readout label="Receiver bandwidth" value={reading(details.bandwidthMhz, 'MHz')} /></dl> : settings.channel?.enabled
          ? <dl className="calculator-readouts"><Readout label="Rx bandwidth (from Channel and polarization)" value={reading(details.bandwidthMhz, 'MHz')} /></dl>
          : <CommitField preservePrecision label="Rx bandwidth" value={settings.bandwidthMhz} unit="MHz" onCommit={value => { if (value <= 0) return 'Enter a bandwidth greater than zero.'; updateSettings({ bandwidthMhz: value }); }} />}
        <CommitField preservePrecision label="Rx noise figure" value={details.noiseFigureDb} unit="dB" onCommit={value => { if (value < 0) return 'Enter a nonnegative noise figure.'; updateNoiseFigure(value); }} />
        <dl className="calculator-readouts"><Readout label="Thermal-noise estimate" value={reading(details.noiseFloorDbm, 'dBm')} /><Readout label="Estimated SNR" value={reading(details.snrDb, 'dB')} /></dl>
        <details>
          <summary>Threshold from I/N</summary>
          <div className="calculator-detail-content">
            <CommitField preservePrecision label="I/N target" value={inDb} unit="dB" onCommit={value => { setInDb(value); setApplyError(''); return undefined; }} />
            <dl className="calculator-readouts"><Readout label="Threshold preview" value={reading(previewThresholdDbm, 'dBm')} /></dl>
            <button type="button" className="ghost" disabled={!Number.isFinite(previewThresholdDbm)} onClick={() => setApplyError(applyThreshold(previewThresholdDbm) ?? '')}>Apply threshold</button>
            {applyError && <p className="field-error" role="alert">{applyError}</p>}
          </div>
        </details>
      </div>
    </details>
    <details>
      <summary>EIRP and power units</summary>
      <div className="calculator-detail-content">
        <dl className="calculator-readouts"><PowerReadout label="Tx power" power={details.txPower} /><PowerReadout label="Boresight EIRP" power={details.eirp} /><PowerReadout label="Rx power" power={details.rxPower} /></dl>
        <p className="muted">Boresight EIRP uses Tx power minus cable loss plus antenna gain, before pattern loss.</p>
        <label className="calculator-limit-toggle"><input type="checkbox" checked={settings.eirpLimitEnabled} onChange={event => updateSettings({ eirpLimitEnabled: event.target.checked })} /> Check EIRP limit</label>
        {settings.eirpLimitEnabled && <><CommitField preservePrecision label="EIRP limit" value={settings.eirpLimitDbm} unit="dBm" onCommit={value => { updateSettings({ eirpLimitDbm: value }); return undefined; }} /><dl className="calculator-readouts"><Readout label="EIRP headroom" value={reading(headroom ?? NaN, 'dB')} /><Readout label="Limit status" value={eirpLimitStatus} /></dl></>}
      </div>
    </details>
    <CalculatorChannel link={link} channel={settings.channel} rejectionModel={channelModel} xpdDb={channelXpdDb} update={channel => updateSettings({ channel })} />
    <CalculatorAnalysis link={link} result={result} details={details} objective={objective} editInput={editInput} profileSource={profileSource} solveState={solveState} />
    <button type="button" className="ghost" disabled={copyStatus === 'copying'} onClick={copyBudget}>Copy link budget</button>
    <span role="status">{copyStatus === 'copied' ? 'Copied' : copyStatus === 'failed' ? 'Clipboard unavailable. Try again with clipboard access enabled.' : ''}</span>
  </section>;
}
