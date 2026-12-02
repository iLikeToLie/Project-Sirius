import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CoverageLegend } from './CoverageLegend';

it('offers layer selection and interference bands with the reference receiver and combination mode', () => {
  const html = renderToStaticMarkup(<CoverageLegend objective="avoidance" showAll={false} onShowAll={() => {}} terrain={false} coverageStyle="bands" onCoverageStyle={() => {}} coverageLayer="interference" onCoverageLayer={() => {}} referenceName="R1" aggregate />);
  for (const label of ['Range', 'Interference', 'Placement', 'Total interference at R1', '(aggregate)', 'Protected margin', 'Coverage style']) expect(html).toContain(label);
  expect(html).not.toContain('Show all bands');
  expect(html).toMatch(/disabled[^>]*>Placement/);
});

it('shows nonzero shared manual losses only in the Interference legend', () => {
  const render = (coverageLayer: 'interference' | 'range', sharedLossDb: number) => renderToStaticMarkup(
    <CoverageLegend objective="avoidance" showAll={false} onShowAll={() => {}} terrain={false} coverageStyle="bands" onCoverageStyle={() => {}} coverageLayer={coverageLayer} onCoverageLayer={() => {}} sharedLossDb={sharedLossDb} onOpenLinkSettings={() => {}} />,
  );
  expect(render('interference', 5.25)).toMatch(/<button[^>]*>Shared manual losses: 5.3 dB<\/button>/);
  expect(render('interference', 0)).not.toContain('Shared manual losses');
  expect(render('range', 4)).not.toContain('Shared manual losses');
});

it('enables Placement for a selected transmitter and explains categories, membership and reciprocity', () => {
  const html = renderToStaticMarkup(<CoverageLegend objective="avoidance" showAll={false} onShowAll={() => {}} terrain={true} coverageStyle="gradient" onCoverageStyle={() => {}} coverageLayer="placement" onCoverageLayer={() => {}} placementName="T1" victimNames={['R2']} servedNames={['R1']} />);
  for (const label of ['Placement for T1', 'Victims: R2', 'Served: R1', 'Recommended', 'Safe', 'Marginal', 'Unsafe', 'Unknown', 'reciprocal', 'approximation']) expect(html).toContain(label);
  expect(html).not.toMatch(/disabled[^>]*>Placement/);
  expect(html).not.toContain('Show all bands');
  expect(html).not.toContain('Coverage style');
});

it('explains an EIRP overage in the Placement legend', () => {
  const html = renderToStaticMarkup(<CoverageLegend objective="desired" showAll={false} onShowAll={() => {}} terrain={false} coverageStyle="bands" onCoverageStyle={() => {}} coverageLayer="placement" onCoverageLayer={() => {}} placementName="T1" eirpOverageDb={2.5} />);
  expect(html).toContain('T1 is 2.50 dB over the EIRP limit; classes use its current power.');
});
