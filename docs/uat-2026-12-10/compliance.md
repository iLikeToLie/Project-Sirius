# Compliance UAT · Web 1.17.0

## Rerun verdicts

- **01 · Pass.** Model is Free space, terrain and buildings are off, ground is 0 m and antennas are at 10 m. [Screenshot](out/01-flat-free-space.png)
- **02–03 · Pass.** Placement is active. Green Recommended appears with the cap off. The cap-on capture changes that known area to Safe and shows 10.50 dB overage. The Recommended swatch is part of the fixed legend. [Cap off](out/02-placement-limit-off.png), [cap on](out/03-placement-limit-on.png)
- **04–05 · Pass.** The range narrows from 11.2 to +∞ dBm to 11.2–19.5 dBm. Set to max applies 19.5 dBm. The overage warning clears and green Recommended returns. [Range](out/04-capped-power-range.txt), [applied power](out/04-applied-tx-power.json), [at-limit map](out/05-placement-at-limit.png)
- **06–10 · Pass for the capped state.** Avoidance shows 3.69 dB protected headroom. Solve caps feed power and blocks a +3.69 dB Tx gain increase while leaving Rx gain available. The clipboard and scenario export capture the expected flat, capped state. [Solve](out/07-solve-avoidance.txt), [clipboard](out/08-clearance-and-copy-clipboard.txt), [export](out/09-exported-scenario.json)

## Summary

All ten steps passed. The Placement map, power range, Solve cap, copied budget and scenario export agreed in the flat fixture. The Guide overstates the cap's scope. No diagnostics were logged.

## Bugs

- **Low · Guide overstates what the EIRP limit does in Solve.** The Guide says the limit “caps each transmitter’s power range and Solve answers.” Separation still uses current power. The spectrum run shows a 17.69 m separation at 27 dBm EIRP with a 24 dBm cap and an overage warning. In this run the +3.69 dB gain answer is displayed while Tx Apply is blocked. [Guide](out/10-guide-definitions.txt), [gain answer](out/07-solve-avoidance.txt), [over-cap distance](../spectrum/out/09-compare-uncapped-and-capped-solve.txt). Source is `src/App.tsx:578`, `src/lib/calculatorExtras.ts:265–284` and `src/components/calculator/CalculatorAnalysis.tsx:182–206`.

## Numbers checked

| Check | Observed and recomputed |
| --- | --- |
| Position and distance | Tx 1.352100, 103.822049 and Rx 1.352100, 103.817551 at 10.00 m AGL. Exported longitude offsets give 500.00 m and the rounded positions match the clipboard. |
| Frequency and losses | 5.80 GHz gives 0.0517 m wavelength and 101.69 dB FSPL at 500 m. Losses sum to 1.50 + 1.00 + 0.50 + 3.00 + 0.50 = 6.50 dB. Diffraction, rejection, derived polarization and pattern losses are zero in the flat, co-channel aligned fixture. Match. |
| Power range | Minimum 11.19 dBm from the −70 dBm requirement, displayed as 11.2. No victim contributes an upper bound. With limit on, 30 − 12 + 1.50 = 19.50 dBm maximum. Starting 30 dBm feed is 10.50 dB over the EIRP limit. Match. |
| Feed, EIRP and received level | 19.50 dBm = 89.125 mW. EIRP = 19.50 + 12 − 1.50 = 30.00 dBm = 1 W. Rx = 19.50 + 12 + 15 − 101.68796 − 6.50 = −61.69 dBm, or 6.780e−7 mW. Before Set to max, Rx is −51.19 dBm. Match. |
| Margin, noise and objective | Link margin 23.31 dB, desired headroom 8.31 dB, protected limit −55 − 3 = −58 dBm, and protected/raw headroom 3.69/6.69 dB. Noise −94.99 dBm at 20 MHz with 6 dB noise figure gives 33.30 dB SNR. The only interferer contributes 100%. Match. |
| Solve | 500 × 10^(−3.68796/20) = 327.02 m, and scan limit 4 × separation = 1308.07 m. Maximum 19.50 dBm matches the cap, despite the unconstrained 23.19 dBm maximum. Extra Tx gain +3.69 dB would exceed the cap by 3.69 dB. Match. |
| Clearance | At 235.29 m (8/17 of the path), first Fresnel radius ≈2.54 m. Flat clearance after Earth bulge is ≈9.9963 m or 393.95% of the radius, above 60%. Match. |
| Scenario export | Schema 10, 30 dBm cap enabled, default Avoidance, Rx threshold −55 dBm, Tx feed 19.5 dBm, free-space model and terrain/buildings off. Match. |
| Guide examples | EIRP 20 + 8 − 2 = 26 dBm. FSPL at 2.4 GHz and 100 m = 80.04 dB. The glossary examples match, including combined interference −96.99 dBm for two −100 dBm signals. |

## UX issues

- While the transmitter is over cap, the legend still shows the fixed Recommended swatch. Actual known cells are demoted to Safe.
- The Guide calls raw-threshold headroom “Interference margin.” The results rail and clipboard use different labels, so a reviewer has to reconcile two distinct reference levels.

## Wording

| Quoted text | Why it reads badly | Plain rewrite |
| --- | --- | --- |
| “EIRP limit (all transmitters, boresight)” | “Boresight” assumes antenna terminology and leaves the scope implicit. | “Maximum radiated power in each transmitter antenna’s strongest direction (EIRP)” |
| “Recalculates the link budget at sampled distances along this bearing, up to 1308.07 m. Shows the start of the passing samples that extend to the farthest verified distance.” | It takes two readings to tell what direction is tested and which passing distance is shown. | “Checks receiver power along the current direction, up to 1,308.07 m. Shows the nearest checked distance from which all farther verified samples meet the protected limit.” |
| “Clearance (60% F1)” | The abbreviation hides what must be clear. | “Path clearance (at least 60% of the first Fresnel zone)” |
| “Clearance as % of F1” | “F1” leaves the denominator undefined. | “Clearance as a percentage of the first Fresnel radius” |
| “Equivalent isotropically radiated power is the power an ideal antenna would need to radiate equally in all directions to match the transmitter’s strength in the direction being considered.” | The long definition obscures the quantities used in the budget. | “EIRP is the equivalent power from an antenna that radiates equally in every direction. For a given direction, add the antenna gain to the transmitter output and subtract the cable loss.” |
| “it caps each transmitter’s power range and Solve answers” | It groups power, gain and distance together even though the cap affects them differently. | “The limit sets a ceiling on transmitter power. Solve caps the maximum power for interference avoidance and blocks power or transmitter-gain changes that would exceed the limit. Distance uses current power and warns when EIRP is over the limit.” |
| “Interference margin” | It is easy to confuse the raw threshold with the protected limit used by Solve. | “Headroom to the interference threshold” |
| “Select a transmitter to show safe placement” | It leaves the action location and result vague. | “Select a transmitter on the map or in Sensors to see where it can move.” |
| “Rooftop TX-01 is 10.50 dB over the EIRP limit; classes use its current power.” | It omits why there are no Recommended cells. | “Rooftop TX-01 exceeds the EIRP limit by 10.50 dB. Reduce transmit power to see which locations qualify as Recommended.” |

## Steps that could not run

- The over-cap receiver mitigation was demonstrated in [run 1](out-run1/06-configure-avoidance.txt), where 23.19 dBm feed would yield 33.69 dBm EIRP against the 30 dBm cap. The rerun enters Avoidance after applying 19.5 dBm, so the current capture cannot verify that recommendation. The receiver-only helper at `src/components/map/SelectedSensorCard.tsx:47,196–198` and `src/lib/interference.ts:205–240` is the relevant path.
- Step 08 verifies clipboard clearance and the flat clearance readout. Its profile chart still says “Loading path profile…”, so a settled chart was not verified here.
