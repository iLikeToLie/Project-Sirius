import { useState, type ComponentProps } from 'react';
import { formatLinearPower } from '../../lib/calculatorExtras';
import { formatNumber } from '../../lib/rf';
import { Tabs, TabPanel } from '../Tabs';
import { CommitField } from '../ui';
import { oneOf, usePref } from '../usePref';
import { BudgetTable, FresnelSection, SensitivityTable, SolveTarget } from './CalculatorAnalysis';

type Props = Omit<ComponentProps<typeof SolveTarget>, 'open'> & {
  activeTab: AnalysisTab;
  onTabChange: (tab: AnalysisTab) => void;
  clearance: ComponentProps<typeof FresnelSection>['data'];
  eirpLimitStatus?: string;
  applyThreshold: (value: number) => string | undefined;
};

type AnalysisTab = 'budget' | 'solve' | 'clearance' | 'sensitivity' | 'power';
const validTab = oneOf<AnalysisTab>('budget', 'solve', 'clearance', 'sensitivity', 'power');
const tabs: { id: AnalysisTab; label: string }[] = [
  { id: 'budget', label: 'Budget' },
  { id: 'solve', label: 'Solve' },
  { id: 'clearance', label: 'Clearance' },
  { id: 'sensitivity', label: 'Sensitivity' },
  { id: 'power', label: 'Power & noise' },
];
const idPrefix = 'calculator-analysis';

const reading = (value: number, unit: string) => Number.isFinite(value) ? `${formatNumber(value)} ${unit}` : 'Unavailable';

function Readout({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function PowerAndNoise({ details, eirpLimitStatus, applyThreshold }: Pick<Props, 'details' | 'eirpLimitStatus' | 'applyThreshold'>) {
  const [inDb, setInDb] = useState(-6);
  const [applyError, setApplyError] = useState('');
  const previewThresholdDbm = details.noiseFloorDbm + inDb;
  const powers = [
    { label: 'Tx power', power: details.txPower },
    { label: 'Boresight EIRP', power: details.eirp },
    { label: 'Rx power', power: details.rxPower },
  ];

  return <>
    <h3>Interference protection</h3>
    <dl className="calculator-readouts">
      <Readout label="Raw interference threshold" value={reading(details.thresholdDbm, 'dBm')} />
      <Readout label="Protected limit" value={reading(details.protectedLimitDbm, 'dBm')} />
      <Readout label="Headroom to threshold" value={reading(details.thresholdHeadroomDb, 'dB')} />
      <Readout label="Headroom to protected limit" value={reading(details.protectedHeadroomDb, 'dB')} />
      <Readout label="Receiver protection margin" value={reading(details.protectionMarginDb, 'dB')} />
    </dl>
    <div className="analysis-table-scroll">
      <table className="power-table" aria-label="Power units by point">
        <thead><tr><th scope="col">Point</th><th scope="col">dBm</th><th scope="col">mW</th><th scope="col">W</th></tr></thead>
        <tbody>{powers.map(({ label, power }) => <tr key={label}>
          <th scope="row">{label}</th>
          <td>{formatNumber(power.dbm)}</td><td>{formatLinearPower(power.mw)}</td><td>{formatLinearPower(power.w)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="muted">Boresight EIRP uses Tx power minus cable loss plus antenna gain, before pattern loss.</p>
    <dl className="calculator-readouts">
      <Readout label="Thermal-noise estimate" value={reading(details.noiseFloorDbm, 'dBm')} />
      <Readout label="Estimated SNR" value={reading(details.snrDb, 'dB')} />
      {eirpLimitStatus && <>
        <Readout label="EIRP headroom" value={reading(details.eirpHeadroomDb ?? NaN, 'dB')} />
        <Readout label="Limit status" value={eirpLimitStatus} />
      </>}
    </dl>
    <div className="solve-card">
      <h3>Threshold from I/N</h3>
      <CommitField preservePrecision label="I/N target" value={inDb} unit="dB" onCommit={value => { setInDb(value); setApplyError(''); return undefined; }} />
      <dl className="calculator-readouts"><Readout label="Threshold preview" value={reading(previewThresholdDbm, 'dBm')} /></dl>
      <button type="button" className="ghost" disabled={!Number.isFinite(previewThresholdDbm)} onClick={() => setApplyError(applyThreshold(previewThresholdDbm) ?? '')}>Apply threshold</button>
      {applyError && <p className="field-error" role="alert">{applyError}</p>}
    </div>
  </>;
}

export function useCalculatorAnalysisTab() {
  return usePref<AnalysisTab>('calculator-analysis-tab', 'budget', validTab);
}

export function CalculatorAnalysisPanel({ activeTab: active, onTabChange, clearance, eirpLimitStatus, applyThreshold, ...props }: Props) {
  const { link, result, details, profileSource } = props;
  return <section className="panel analysis-panel" aria-labelledby="calculator-analysis-heading">
    <div className="panel-heading"><div>
      <p className="eyebrow">ANALYSIS</p>
      <h2 id="calculator-analysis-heading">{Number.isFinite(result.receivedPowerDbm)
        ? `How ${formatNumber(result.receivedPowerDbm, 2)} dBm is reached`
        : 'Link budget'}</h2>
    </div></div>
    <Tabs label="Calculator analysis" tabs={tabs} active={active} onChange={onTabChange} idPrefix={idPrefix} />
    <TabPanel idPrefix={idPrefix} id="budget" active={active === 'budget'}>
      <div className="analysis-content">
        <BudgetTable {...props} />
        <h3>Loss breakdown</h3>
        <dl className="calculator-readouts loss-list">
          {details.losses.map(([label, loss]) => <Readout key={label} label={label} value={reading(loss, 'dB')} />)}
          <Readout label="Total system losses" value={reading(result.totalLossDb, 'dB')} />
        </dl>
      </div>
    </TabPanel>
    <TabPanel idPrefix={idPrefix} id="solve" active={active === 'solve'}>
      <SolveTarget {...props} open={active === 'solve'} />
    </TabPanel>
    <TabPanel idPrefix={idPrefix} id="clearance" active={active === 'clearance'}>
      <div className="analysis-content">
        <FresnelSection link={link} data={clearance} profileSource={profileSource} active={active === 'clearance'} />
      </div>
    </TabPanel>
    <TabPanel idPrefix={idPrefix} id="sensitivity" active={active === 'sensitivity'}>
      <div className="analysis-content"><SensitivityTable {...props} /></div>
    </TabPanel>
    <TabPanel idPrefix={idPrefix} id="power" active={active === 'power'}>
      <div className="analysis-content">
        <PowerAndNoise details={details} eirpLimitStatus={eirpLimitStatus} applyThreshold={applyThreshold} />
      </div>
    </TabPanel>
  </section>;
}
