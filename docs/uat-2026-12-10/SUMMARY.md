# Project Sirius web 1.17.0 UAT summary

> Saved 10 December 2026 from a cloud session. The per-persona reports sit beside this file. Evidence links (`out/…` screenshots, text dumps and JSON) pointed at the session scratchpad and were not kept; rerun the scripts described in `BRIEF.md` to regenerate them. UAT-09 was added after Codex's summary, from run-1 evidence and a source check.

The six reruns recorded 72 passes and one picker timeout. Event contributed eight passes from its original run. This table uses evidence in each persona’s current `out/` directory.

## Confirmed app bugs

| ID | Persona | Severity | Description | Evidence | Source location |
| --- | --- | --- | --- | --- | --- |
| UAT-01 | phone | Low | Pinned Scenario inputs truncate Tower sector A and B to the same text when comparing statuses. | [Placements screenshot](phone/out/04-scroll-phone-placements-table.png) | `src/App.tsx:535`, `src/styles.css:276,283,342` |
| UAT-02 | phone | Low | Calculator displays Invalid input while valid defaults wait for terrain data. | [Initial and settled readouts](phone/out/01-open-phone-calculator.txt) | `src/App.tsx:305–309,357`, `src/components/calculator/CalculatorAnalysis.tsx:82–88` |
| UAT-03 | event | Low | Import fits the markers within the map canvas but the budget drawer obscures the repeater label and part of its icon. | [Auto-fit screenshot](event/out/04-import-and-auto-fit.png), [geometry](event/out/04-import-and-auto-fit.txt) | `src/components/map/SensorMap.tsx:272–286,456–473`, `src/styles.css:706` |
| UAT-04 | a11y | Moderate | Placement classes rely on colour for known areas and have no accessible per-location readout. | [Map](a11y/out/07-workspace-focus-and-coverage.png), [AX tree](a11y/out/07-workspace-focus-and-coverage-ax.json) | `src/components/map/SensorMap.tsx:106–131,505–515`, `src/components/map/CoverageLegend.tsx:47–62` |
| UAT-05 | a11y | Moderate | Sensor details tabs ignore arrow keys, each takes a Tab stop, and the content lacks tabpanel semantics. | [Key trace](a11y/out/steps.json), [AX tree](a11y/out/08-sensor-details-tabs-ax.json) | `src/components/map/SelectedSensorCard.tsx:85–100` |
| UAT-06 | a11y | Moderate | Confirming sensor deletion drops focus to the document. | [After deletion](a11y/out/16-sensor-delete-accept.png), [focus trace](a11y/out/steps.json) | `src/components/map/SensorListCard.tsx:59–73`, `src/components/map/MapWorkspace.tsx:476` |
| UAT-07 | a11y | Low | Gain sweep curves differ only in colour, and the text preview omits 11 of 31 sampled points. | [Chart](a11y/out/12-gain-sweep-focus.png), [preview](a11y/out/12-gain-sweep-focus.txt) | `src/App.tsx:466–472` |
| UAT-08 | compliance | Low | Guide implies the EIRP cap applies to all Solve answers even though separation uses current power. | [Guide](compliance/out/10-guide-definitions.txt), [over-cap Solve](spectrum/out/09-compare-uncapped-and-capped-solve.txt) | `src/App.tsx:578`, `src/lib/calculatorExtras.ts:265–284`, `src/components/calculator/CalculatorAnalysis.tsx:182–206` |
| UAT-09 | compliance | Moderate | A receiver's "Possible fixes" suggests reducing the transmitter to 23.19 dBm feed, which is still 3.69 dB over the 30 dBm EIRP cap (cap allows 19.5 dBm); `mitigations()` ignores the EIRP limit. Added by Claude from run-1 evidence plus source check. | [Run 1 avoidance](compliance/out-run1/06-configure-avoidance.txt) | `src/lib/interference.ts:205` (no EIRP handling), shown at `src/components/map/SelectedSensorCard.tsx:47,196–198` |

## Open reports

- **Sector beam wedge not seen — did not reproduce.** The settled import shows both wedges on unselected sensors. Both centers are in view and unobscured, with 90°/270° rotation and 22% fill. The first campus run captured the camera before auto-fit settled. The original report’s conditions remain unknown. [Screenshot](campus-ptp/out/02-import-campus-and-inspect-both-wedges.png), [geometry](campus-ptp/out/02-import-campus-and-inspect-both-wedges.txt)
- **Last edit lost on quick close — did not reproduce in iPhone 13 emulation.** The 250 → 300 m edit survived closing the Chromium page and reopening in the same context. Close was called after 17.88 ms and completed after 20.71 ms, inside both the 300 ms test window and the 400 ms save debounce. Physical iPhone closure remains untested. [Persistence trace](phone/out/06-quick-close-and-reopen.txt)

## Numbers checked

**65 matched / 0 mismatched** at displayed precision, counted by completed comparison row in the persona reports, with related values counted together. Partial rows with confirmed comparisons count those comparisons only. The inconclusive campus default terrain row is excluded. Functional defects and unavailable independent inputs are outside the numeric tally.

| Persona | Matched | Mismatched |
| --- | ---: | ---: |
| [Phone](phone.md#numbers-checked) | 8 | 0 |
| [Co-site](cosite.md#numbers-checked) | 14 | 0 |
| [Spectrum](spectrum.md#numbers-checked) | 12 | 0 |
| [Campus](campus-ptp.md#numbers-checked) | 6 | 0 |
| [Compliance](compliance.md#numbers-checked) | 9 | 0 |
| [Accessibility](a11y.md#numbers-checked) | 6 | 0 |
| [Event](event.md#numbers-checked) | 10 | 0 |

## Steps and details still unverified

- **Accessibility 03, Import cancel.** Enter was logged on the focused Import button, but the Playwright filechooser event timed out before confirmation. Treat as a script/harness fault for triage. Import acceptance passed with the same key after reload, and the archived first run reached dismissal. The exact timeout cause and native picker/confirmation focus order remain unknown. [Rerun trace](a11y/out/steps.json)
- **Compliance 06, over-cap mitigation.** Run 1 showed a suggestion of 23.19 dBm feed, equivalent to 33.69 dBm EIRP with a 30 dBm cap. The rerun set the feed to 19.5 dBm first, so the historical issue remains outside the current-evidence table. [Rerun avoidance](compliance/out/06-configure-avoidance.txt), [archived first run](compliance/out-run1/06-configure-avoidance.txt)
- **Compliance 08, settled profile chart.** The copied and displayed clearance values matched. The chart still displayed Loading path profile. [Capture](compliance/out/08-clearance-and-copy.txt)
- **Campus 01 and 09–11, independent terrain replay.** The captures lack the raw endpoint and profile samples needed to independently reproduce the default terrain-adjusted loss and exact live Fresnel percentage. [Default](campus-ptp/out/01-open-workspace-and-check-default-fit.txt), [live profile](campus-ptp/out/11-read-calculator-clearance-with-live-data.txt)
- **Additional coverage.** Coverage worker Retry, a linked Solve capture explicitly showing the range-loading state, and physical iPhone tab closure were not verified.

## Wording

Runtime substitutions from the same template are grouped. Control labels identify interactive elements. Readout labels identify displayed values, headings or statuses.

| Type | Observed text | Source | Plain rewrite |
| --- | --- | --- | --- |
| Readout label | “BORESIGHT EIRP” | `src/App.tsx:317`; `src/lib/calculatorExtras.ts:92` | “Effective radiated power in the antenna’s strongest direction (EIRP)” |
| Sentence | “Paths are treated as reciprocal; terrain diffraction from the receiver side is an approximation. Grey hatching marks unknown paths or ground.” | `src/components/map/CoverageLegend.tsx:57` | “We assume the signal loses the same amount of power in either direction. We estimate how terrain blocks the signal from the receiver’s side. Grey stripes mark places where we lack path or ground data.” |
| Sentence | “Links and Aim at references to it are cleared.” | `src/components/map/SensorListCard.tsx:71` | “This removes links to this sensor and clears any antenna aim settings that point to it.” |
| Sentence | “Sets downtilt to 1.1°. This updates downtilt once. Later moves keep the applied tilt.” / “Sets downtilt to −1.1°. This updates downtilt once. Later moves keep the applied tilt.” | `src/components/TiltTowardTarget.tsx:43` | “Tilt [up or down] by 1.1° toward the target. The tilt stays fixed if either antenna moves.” |
| Help text | “From north, clockwise” | `src/components/map/SelectedSensorCard.tsx:125` | “Measure clockwise from north.” |
| Readout label | “Tx 0° off axis, 1° below · Rx 0° off axis, 1° above” | `src/components/map/LinkBudgetDrawer.tsx:18–25` | “Both antennas point along the link horizontally. The path is 1° below the horizon at the transmitter and 1° above it at the receiver.” |
| Readout label | “CLEARANCE AS % OF F1” | `src/components/calculator/CalculatorAnalysis.tsx:258` | “Clearance as a percentage of the first Fresnel radius” |
| Readout label | “LIMITING OBSTRUCTION” | `src/components/calculator/CalculatorAnalysis.tsx:260` | “Point with the least Fresnel clearance” |
| Readout label | “Clearance: los · terrain and buildings” | `src/components/map/LinkBudgetDrawer.tsx:223` | “Clear line of sight with terrain and buildings included” |
| Readout label | “TO PROTECTED LIMIT” | `src/App.tsx:313` | “Headroom below the protected limit” |
| Control label | “EIRP limit (all transmitters, boresight)” | `src/components/map/LinkSettingsCard.tsx:72` | “Maximum radiated power in each transmitter antenna’s strongest direction (EIRP)” |
| Sentence | “Recalculates the link budget at sampled distances along this bearing, up to 1308.07 m. Shows the start of the passing samples that extend to the farthest verified distance.” | `src/components/calculator/CalculatorAnalysis.tsx:177` | “Checks receiver power along the current direction, up to 1,308.07 m. Shows the nearest checked distance from which all farther verified samples meet the protected limit.” |
| Readout label | “Clearance (60% F1)” | `src/lib/calculatorExtras.ts:90` | “Path clearance (at least 60% of the first Fresnel zone)” |
| Sentence | “Equivalent isotropically radiated power” | `src/App.tsx:554` | “EIRP measures how strong the transmitted signal is in a given direction, compared with an antenna that sends power equally in every direction.” |
| Sentence | “it caps each transmitter’s power range and Solve answers” | `src/App.tsx:578` | “The limit sets a ceiling on transmitter power. Solve caps the maximum power for interference avoidance and blocks power or transmitter-gain changes that would exceed the limit. Distance uses current power and warns when EIRP is over the limit.” |
| Readout label | “Interference margin” | `src/App.tsx:532,578` | “dB below the interference threshold. A negative value means the signal is above the threshold.” |
| Sentence | “Select a transmitter to show safe placement” | `src/components/map/CoverageLegend.tsx:49` | “Select a transmitter on the map or in Sensors to see where it can move.” |
| Sentence | “Rooftop TX-01 is 10.50 dB over the EIRP limit; classes use its current power.” | `src/components/map/CoverageLegend.tsx:54` | “Rooftop TX-01 exceeds the EIRP limit by 10.50 dB. Reduce transmit power to see which locations qualify as Recommended.” |
| Readout label | “C/I -1.93 dB · Required 10.00 dB” | `src/components/map/SelectedSensorCard.tsx:190` | “Signal-to-interference ratio: −1.93 dB. This receiver needs at least 10.00 dB.” |
| Sentence | “Avoidance: every transmitter is assessed as interference.” | `src/components/map/SelectedSensorCard.tsx:194` | “In Avoidance mode, every transmitter counts as interference at this receiver.” |
| Control label | “Strongest (re-ranks as you edit)” | `src/components/map/LinkBudgetDrawer.tsx:101` | “Automatically show the strongest signal at this receiver” |
| Control label | “Simple (ACR)” | `src/components/map/LinkSettingsCard.tsx:80`; `src/components/calculator/CalculatorChannel.tsx:75` | “Fixed rejection for non-overlapping channels” |
| Sentence | “Default frequency applies to sensors using the scenario default. Each sensor has its own bandwidth; receivers keep both ACR and mask settings when the model changes. Receivers can override the protection margin. Antenna gains and cable losses belong to each sensor.” | `src/components/map/LinkSettingsCard.tsx:89` | “Sensors use this frequency unless you set their channel separately. Set bandwidth, antenna gain and cable loss on each sensor. Switching rejection models keeps each receiver’s fixed rejection and mask settings. You can also set a protection margin on each receiver.” |
| Sentence | “Offset = absolute separation between the Tx and Rx channel centres (MHz). Overlapping channels use in-band overlap instead; below the first offset, the first rejection applies.” | `src/components/RejectionMaskEditor.tsx:11` | “Offset is the difference between the transmit and receive channel centres, in MHz. If the channels overlap, rejection depends on how much of the transmit channel falls inside the receive channel. For separate channels closer than the first offset, use the first row’s rejection.” |
| Caption and sentence | “Interference matrix — desired: fade-adjusted link margin; interferer: protected margin. Select a cell to inspect its link budget.” | `src/components/map/InterferenceMatrix.tsx:26` | “For a desired link, the cell shows received power minus the required signal level. For an interferer, it shows the protected limit minus received power. Select a cell to see its link budget.” |
| Sentence | “Extra loss on every pair; per-sensor mismatch is added on top.” | `src/components/map/LinkSettingsCard.tsx:68`; `src/components/map/LinkBudgetDrawer.tsx:209` | “Apply this polarization loss to every link. Any extra loss from different transmitter and receiver polarizations is added separately.” |
| Readout label | “unknown · Diffraction 0.00 dB · 10.0 m 3D separation” | `src/components/map/SelectedSensorCard.tsx:191` | “Free-space model. Clearance is unchecked. The antennas are 10.0 m apart.” |
| Heading | “RF LINK & INTERFERENCE SCREENING” | `src/App.tsx:207` | “Check radio links and interference” |
| Readout label | “Total antenna elevation” | `src/components/map/SelectedSensorCard.tsx:156` | “Antenna elevation (ground elevation + mounting height)” |
| Control label and column heading | “Pol. loss (dB)” | `src/App.tsx:489,535` | “Loss from mismatched antenna polarization (dB)” |
| Control label and column heading | “Obstr. loss (dB)” | `src/App.tsx:490,535` | “Signal loss from obstacles (dB)” |
| Control label | “Sort by received-power rank” | `src/App.tsx:513` | “Show strongest received signal first” |
| Readout label | “PREDICTED RECEIVED POWER” | `src/App.tsx:305` | “Expected signal at the receiver” with “Higher dBm means a stronger signal. −60 dBm is stronger than −80 dBm.” |
| Sentence | “The web app reproduces the Version 3 workbook's free-space link budget, distance sweep, selectable Tx/Rx gain sweep, and placement comparison.” | `src/App.tsx:578` | “Estimate signal strength, see how it changes with distance or antenna gain, and compare possible sites.” |
| Heading | “Aggregate vs worst-single interference” | `src/App.tsx:565` | “Combined interference or strongest interfering signal” |
| Column help | “Received-power rank (1 = strongest)” | `src/App.tsx:493` | “Rank by signal strength (1 is strongest). Check Status to see whether the site meets your goal.” |
| Default field value | “Rooftop direct LOS” | `src/data/defaults.ts:7` | “Rooftop with a clear path” |
| Status label | “INVALID INPUT” | `src/lib/rf.ts:45,56`; `src/App.tsx:305–309,357` | “Waiting for terrain data” while the request is pending. |
| Sentence | “Path data loading - results may change” | `src/components/calculator/CalculatorAnalysis.tsx:87` | “Loading terrain data to estimate signal strength.” |
| Sentences | “Replace the current scenario with spectrum-bench.json? Export first to keep a copy.” / “Replace the current scenario with spectrum-matrix.json? Export first to keep a copy.” | `src/App.tsx:178` | “Import [filename] and replace your current scenario? To keep a copy, cancel and export first.” |
| Column heading | “Required level (dBm)” | `src/App.tsx:432,437–445` | “Required receive power (dBm)” with help “Receiver sensitivity plus the fade margin target.” |
| Readout label | “Thermal-noise estimate” | `src/components/calculator/CalculatorAnalysisPanel.tsx:64` | “Estimated receiver noise” with help “Uses the receiver bandwidth and noise figure.” |
| Heading | “Threshold from I/N” | `src/components/calculator/CalculatorAnalysisPanel.tsx:72` | “Set the interference threshold from receiver noise.” |
| Control label | “I/N target” | `src/components/calculator/CalculatorAnalysisPanel.tsx:73` | “Target interference-to-noise ratio (dB).” |
| Readout label | “XPD / polarization (derived)” | `src/lib/calculatorExtras.ts:15` | “Loss from transmit and receive polarization mismatch (calculated).” |
| Help text | “Fixed path losses” | `src/components/calculator/CalculatorAnalysis.tsx:193,202` | “Uses the current path losses.” |
| Sentence | “Current EIRP is over the limit” | `src/components/calculator/CalculatorAnalysis.tsx:186` | “At the current power and antenna gain, EIRP is 3.00 dB above the limit.” |
| Column heading | “Protected limit (dBm)” | `src/App.tsx:436–445` | “Interference limit with protection margin (dBm).” |
| Help text | “Limited by EIRP limit (24.00 dBm)” | `src/components/map/SelectedSensorCard.tsx:211`; `src/components/calculator/CalculatorAnalysis.tsx:195` | “The [limit] dBm EIRP limit caps transmit power at [maximum] dBm.” |
| Sentence | “Minimum required by RX-01 · Spectrum monitoring station for sensitivity plus fade margin and required C/I.” | `src/components/map/SelectedSensorCard.tsx:217` | “RX-01 · Spectrum monitoring station sets the minimum power. It must receive a strong enough signal to meet its fade margin and signal-to-interference targets.” |
| Control label | “Set to max” | `src/components/map/SelectedSensorCard.tsx:221` | “Set transmit power to [maximum] dBm.” |
| Sentences | “From the Link workspace: RX-07 · Spectrum monitoring station treats this Tx as an interferer. Changing it edits RX-07 · Spectrum monitoring station.” | `src/App.tsx:295` | “RX-07 · Spectrum monitoring station treats TX-05 as interference. Changing the objective updates RX-07’s settings in the Link workspace.” |
