## Rerun verdicts

- **03–06 and 10 · Pass.** The settled screenshots show dotted sensitivity at −85, long-dashed Required level at −70 and evenly dashed threshold at −50 dBm. Step 10 has dash-dot protected limit at −53 dBm. The received traces agree with the preview rows to chart resolution. [03](out/03-distance-sweep-at-2-4-ghz.png), [04](out/04-gain-sweep-at-2-4-ghz.png), [05](out/05-distance-sweep-at-4-8-ghz.png), [06](out/06-gain-sweep-at-4-8-ghz.png), [10](out/10-sweep-with-protected-limit.png)
- **11–12 · Pass.** On Link, Set to max applied 17.00 dBm. The drawer shows −56.97 dBm and all seven desired matrix cells show 13.03 dB. Both scroll axes reach their end. [Range](out/11-import-twelve-sensors-and-apply-capped-power-range.txt), [matrix](out/12-inspect-and-scroll-the-interference-matrix.txt), [steps](out/steps.json)

## Summary

All 13 steps passed. The ten console entries are aborted OneMap image requests (net::ERR_ABORTED), with no console exception or page error and no impact shown on numerical checks. [Console](out/console.json)

## Bugs

No spectrum-specific app bugs confirmed. The shared startup Invalid input message is tracked under phone.

## Numbers checked

FSPL below uses `32.44 + 20 log10(f MHz) + 20 log10(d km)`. Received power uses Tx power plus both gains minus FSPL and system losses. Each row cites the numbered evidence in `out/`.

| Step and observed evidence | Recomputed result and verdict |
| --- | --- |
| 01 · Version in TXT and PNG | WEB 1.17.0 · V3 MODEL matches the brief. |
| 02 · Bench results | At 2.4 GHz and 100 m, FSPL 80.04422 dB and wavelength 0.1249 m. Losses total 3 dB, Rx 27 − FSPL = −53.04 dBm, EIRP 20 − 1 + 8 = 27.00 dBm (0.50119 W). Sensitivity −85 and 15 dB fade target give required −70 dBm, raw link margin 31.96 dB and fade-adjusted margin 16.96 dB. Raw/protected headroom 3.04/0.04 dB. All match. |
| 03 and 05 · Distance preview, 100/200/300 m | FSPL at 2.4 GHz is 80.04/86.06/89.59 dB, yielding −53.04/−59.06/−62.59 dBm. At 4.8 GHz, 20 log10(2) adds 6.0206 dB before rounding, yielding FSPL 86.06/92.09/95.61 and Rx −59.06/−65.09/−68.61. All six values match. |
| 04 and 06 · Gain preview, 0/4/8 dBi, distance columns 100/200/300 m | 19 + swept gain − FSPL gives 2.4 GHz rows (−61.04/−67.06/−70.59), (−57.04/−63.06/−66.59), (−53.04/−59.06/−62.59). At 4.8 GHz the rows are (−67.06/−73.09/−76.61), (−63.06/−69.09/−72.61), (−59.06/−65.09/−68.61). All 18 values match. |
| 03–06 and 10 · Preview counts and references | Three points per preview. Distance/gain maxima of 1,000/301 match the sweep implementations. Sensitivity −85, required −85 + 15 = −70 and threshold −50 dBm match every row at both frequencies. Step 10 adds the protected limit −50 − 3 = −53 dBm. |
| 07 · Noise and aligned polarization | With V/V and 20 MHz, −174 + 10 log10(20,000,000) + 6 = −94.99 dBm. Rx minus noise = 41.95 dB SNR. Noise plus −6 dB I/N = −100.99 dBm preview. Thresholds −50/−53 dBm and headroom 3.04/0.04 dB match. Converting with 10^(dBm/10) gives Tx 100 mW (0.1 W), EIRP 501.19 mW (0.50119 W), Rx 4.961e−6 mW (4.961e−9 W). All match. |
| 08 · Cross-polarization budget | V/H adds 15 dB XPD and overlapping identical channels add 0 dB rejection. Running levels in dBm are 20 → 19 → 27 → −53.04 → −54.04 → −55.04 → −70.04 → −68.04. Non-FSPL losses sum to 18 dB (1 + 1 + 1 + 15, with environment, other and rejection zero). Required level remains −70 dBm. All match. |
| 09 · Avoidance Solve | To reach −53 dBm from −68.04422 takes +15.04 dB. Uncapped max 20 + 15.04 = 35.04 dBm. Capped max 24 + 1 − 8 = 17.00 dBm. Separation for 65 dB FSPL is 100 × 10^((65−80.04422)/20) = 17.69 m. The unapplied solution leaves EIRP at 27 dBm (3 dB over) and Tx at 20 dBm. Applying +15.04 dB on Tx would be 18.04 dB over and the source disables that action. Raw link margin 16.96 dB, protected/raw headroom 15.04/18.04 dB, SNR 26.95 dB and losses 18 dB all match. |
| 10 · Avoidance distance preview | 12 − FSPL gives −68.04/−74.06/−77.59 dBm at 100/200/300 m, matching the current 20 dBm Tx sweep. |
| 11 · Pre-click power range | Equal heights and 0.001° north separation give 111.195 m and 80.96594 dB FSPL. Desired Rx is −53.97 dBm, matching the drawer in the PNG. Each interferer is −108.96594 dBm, so four sum to −102.94534 dBm. Serving target is max(−70, −102.94534 + 10) = −70 dBm, giving minimum 3.96594 dBm. Cap is 24 + 1 − 8 = 17 dBm, matching the captured 4.0 to 17.0 dBm and 24.00 dBm note. After applying, predicted Rx is −56.97 dBm. The applied value and resulting Rx match. |
| 12 · Matrix and scrolling | 5 Tx × 7 Rx = 35 cells and seven footer assessments. All 28 interferer cells are −53 − (−108.96594) = 55.97 dB. Each footer shows −102.95 dBm and “Below interference threshold.” All seven desired cells show 13.03 dB, matching −56.96594 − (−70) at the applied 17 dBm. Both offsets reach their calculated maximums, 1858 − 1380 = 478 px and 379 − 191 = 188 px, with the far edge and footer visible in the PNG. |
| 13 · TX-05 → RX-07 | Drawer and linked Calculator both show −20 + 8 + 2 − 18 − 80.96594 = −108.97 dBm. The linked note identifies TX-05 as an interferer and the objective verdict agrees with the matrix. Protected/raw headroom 55.97/58.97 dB, sensitivity margin −23.97 dB, noise −94.99 dBm, SNR −13.98 dB, threshold preview −100.99 dBm and EIRP −13 dBm (37 dB below cap) all match. Tx/EIRP/Rx convert to 0.01/0.050119/1.269e−11 mW and 1.000e−5/5.012e−5/1.269e−14 W. |

Source checks used `src/lib/rf.ts:32–96` (FSPL, link budget, sweeps), `src/lib/isolation.ts:4–13` (polarization and noise), `src/lib/activeLink.ts` (linked pair inputs), `src/lib/calculatorExtras.ts:17–64,265–307` (power units, noise, budget and Solve), `src/components/calculator/CalculatorAnalysis.tsx:134,203–204` (Tx gain cap), `src/lib/geo.ts:9–23` (distance), `src/lib/interference.ts:32,308–359` (aggregate, serving target and cap), `src/lib/antenna.ts:215` (EIRP conversion), and `src/components/map/InterferenceMatrix.tsx` (cell and assessment rendering).

## UX issues

- The default TX card opens on Sensor, while the power-range action is on Link. After applying a value there, users must return to Sensor to see the power field (`out/11-*.png`, `SelectedSensorCard.tsx:98–116,160,203–221`).
- At the far bottom-right of the matrix, receiver column names and transmitter row labels are offscreen. The cells and footer stay reachable, but identifying which pair a visible number belongs to takes more effort (`out/12-*.png`).
- The first captured frame shows “Invalid input” alongside “Elevation unavailable” and a missing prediction. The screenshot establishes the startup state only. The label can suggest a bad user entry while elevation is unavailable (`out/01-*.png`).
- Sweep PNGs show solid received traces, dotted sensitivity, long-dashed required level and evenly dashed threshold in both chart and legend. Step 10 adds protected-limit dash-dot. The source patterns are [2,4], [10,5], [5,5] and [9,4,2,4], respectively, with matching legend styles (`src/App.tsx:429–445`, `src/components/SweepChart.tsx:19–24`).

## Wording

| Quoted text | Why it reads badly | Plain rewrite |
| --- | --- | --- |
| “Replace the current scenario with spectrum-bench.json? Export first to keep a copy.” | The second sentence leaves the return path implicit. | “Import spectrum-bench.json and replace your current scenario? To keep a copy, cancel and export your current scenario first.” |
| “Replace the current scenario with spectrum-matrix.json? Export first to keep a copy.” | The same prompt leaves the return path implicit. | “Import spectrum-matrix.json and replace your current scenario? To keep a copy, cancel and export your current scenario first.” |
| “Required level (dBm)” | The column omits what must meet the level and how it is set. | “Required receive power (dBm)” with help “Receiver sensitivity plus the fade margin target.” |
| “Thermal-noise estimate” | The label leaves the noise figure and bandwidth implicit. | “Estimated receiver noise” with help “Uses the receiver bandwidth and noise figure.” |
| “Threshold from I/N” | The acronym obscures the threshold being calculated. | “Set the interference threshold from receiver noise.” |
| “I/N target” | The label gives neither quantity nor their relationship. | “Target interference-to-noise ratio (dB).” |
| “XPD / polarization (derived)” | The slash and “derived” obscure the separate automatic loss. | “Loss from transmit and receive polarization mismatch (calculated).” |
| “Fixed path losses” | It reads like a setting and leaves what stays fixed unclear. | “Uses the current path losses.” |
| “Current EIRP is over the limit” | The message gives no size for the overage and sits under a distance answer. | “At the current power and antenna gain, EIRP is 3.00 dB above the limit.” |
| “Protected limit (dBm)” | The label omits what it protects and how it relates to the other threshold. | “Interference limit with protection margin (dBm).” |
| “Interference matrix — desired: fade-adjusted link margin; interferer: protected margin. Select a cell to inspect its link budget.” | Both margins are shorthand, and the directions of positive headroom are unclear. | “Desired links show how far received power is above the required level. Interferers show how far received power is below the protected limit. Open a cell to see its link budget.” |
| “Limited by EIRP limit (24.00 dBm)” | It repeats “limit” and can make 24 dBm look like a transmitter setting. | “The 24.00 dBm EIRP limit caps transmit power at 17.00 dBm.” |
| “Minimum required by RX-01 · Spectrum monitoring station for sensitivity plus fade margin and required C/I.” | It compresses two separate receiver checks and leaves C/I unexplained. | “RX-01 · Spectrum monitoring station sets the minimum power. It must receive a strong enough signal to meet its fade margin and signal-to-interference targets.” |
| “Set to max” | The button leaves the quantity implicit. | “Set transmit power to 17.0 dBm.” |
| “From the Link workspace: RX-07 · Spectrum monitoring station treats this Tx as an interferer. Changing it edits RX-07 · Spectrum monitoring station.” | “It” has two possible referents and the receiver name is repeated. | “RX-07 · Spectrum monitoring station treats TX-05 as interference. Changing the objective updates RX-07’s settings in the Link workspace.” |
| “Invalid input” | The startup frame points to elevation rather than an actionable input field. | “Received power unavailable while elevation data is missing.” |

## Steps that could not run

All scripted checks were verified. Terrain-loading Solve was outside this manual/free-space fixture.
