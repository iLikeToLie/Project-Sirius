# Event radio officer UAT · Web 1.17.0

## Rerun needed

None for this judgment. All eight steps returned OK. The coordinate text capture had a case-sensitive filter (SCRIPT FAULT). Step 04's input assertions and screenshot independently verify both coordinates. The filter in `run.mjs` now accepts the rendered uppercase labels. The updated script passed `node --check`.

## Summary

The event file imported and exported successfully. The reviewed JSON matches the import with only Control Tower's distance changed. Its 500 m edit moved it to first place while the Calculator continued to show the imported Gate Radio link.
All three imported marker boxes fit inside the map canvas. The Link Budget drawer still obscures part of the repeater marker and its label.

## Bugs

- **Low · APP BUG · Step 04** — Import should frame all three markers with readable map labels. The Event Repeater's icon is partly covered by the Link Budget drawer and its name is hidden. Gate Radio and Remote Parking Radio are readable. `out/04-import-and-auto-fit.png` shows the obstruction and the text file confirms all three marker boxes are within the canvas. The repeater center is 70 px above the canvas bottom. `src/components/map/SensorMap.tsx:272` fits sensor coordinates with fixed bottom padding, and its label placement at lines 456–473 passes only sensor geometry to `src/components/map/markerLabels.ts:28`. The drawer overlays the map per `src/styles.css:706`. The repeater remains identifiable from the Sensors list.

## Numbers checked

Placements use `src/App.tsx:496` and `src/lib/rf.ts:37–131`. At 450 MHz, FSPL is 85.50425 + 20 log₁₀(distance in km). Every row has 3/2 dBi gains and 1/1/0/0/0 dB losses, so displayed total loss is 2.00 dB and received power is 23 − FSPL. Margins are received power + 72 and −55 − received power. The required level is −64 dBm. FSPL is a calculation intermediate. All displayed values, ranks, distances and statuses match `expected.md` and `out/05-*.txt` / `out/06-*.txt`.

| Site | Distance (m) | FSPL (dB) | Rx (dBm) | Link / interference margin (dB) | Verdict | Rank before → after |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Car Park Mast | 4000 | 97.55 | −74.55 | −2.55 / 19.55 | No link | 3 → 3 |
| Stage Roof | 1000 | 85.50 | −62.50 | 9.50 / 7.50 | Acceptable link | 1 → 2 |
| Control Tower, before | 2000 | 91.52 | −68.52 | 3.48 / 13.52 | Weak link | 2 |
| Control Tower, after | 500 | 79.48 | −56.48 | 15.52 / 1.48 | Acceptable link | 1 |

| Evidence | Recomputed or verified | Match |
| --- | --- | --- |
| 01–03 defaults | Web 1.17.0 · V3 Model, Campus Backhaul A, 2 of 12 sensors. At startup the elevation-dependent figures are provisional. 30 + 12 − 1.50 = 40.50 dBm or 11.22 W, and 20 MHz / 6 dB gives −94.99 dBm noise. Once available, the displayed 101.70 dB FSPL and 6.50 dB losses give −51.20 dBm. From that, link margin is 33.80 dB, required level −70.00 dBm, clearance above required 18.80 dB, headroom −16.80 / −13.80 dB to protected/raw limits, and SNR 43.79 dB. 5.8 GHz gives 0.0517 m wavelength. The exact terrain inputs to the settled FSPL were not captured. | Yes, at captured precision |
| 03–04 map geometry | Canvas 1402 × 688 px. Default centers (753,344), (649,344). Imported centers (397,618), (397,580), (905,110). With 40 px marker boxes all are inside. Count changes from 2 to 3 of 12 and old markers disappear. Gate coordinates 1.309123°, 103.820123° match the fixture. Terrain off gives 0 + 10 = 10.0 m antenna elevation. | Yes for bounds and values. Drawer overlap above. |
| 04 zones and map links | Inverting FSPL at −72, −64 and −55 dBm gives 2983.92, 1187.92 and 421.49 m → 2.98 km, 1.19 km and 421 m. Tangent-plane distances are 1000.76 and 18848.46 m → 1.00 and 18.85 km. Remote Parking gets −88.01 dBm, below sensitivity, consistent with No link. See `src/lib/thresholds.ts:22`, `src/lib/geo.ts:9–24` and `src/components/map/MapWorkspace.tsx:250–252`. | Yes |
| 07 Calculator link | Equal 10 m antenna elevations and 0.009° latitude separation give 1000.7557 m (displayed as 1001 m). At 450 MHz, FSPL is 85.51081 dB and wavelength is 0.6662 m. With 20 dBm, gains 3/2 dBi and 2.00 dB system losses, Rx is −62.51081 dBm → −62.51 dBm. It clears −64.00 dBm by 1.49 dB and −72.00 dBm sensitivity by 9.49 dB. The desired verdict and summary match the brief. | Yes |
| 07 Calculator power and noise | 20 + 3 − 1 = 22.00 dBm EIRP or 0.15849 W. −55 − 3 = −58 dBm protected limit, giving 4.51 dB protected and 7.51 dB raw headroom. −174 + 10 log₁₀(20 million) + 6 = −94.99 dBm noise and Rx minus noise is 32.48 dB SNR. Meter endpoints are −82 / −48 dBm using the displayed threshold and protection references with 10 dB padding. See `src/lib/calculatorExtras.ts:22–61`, `src/lib/isolation.ts:13` and `src/App.tsx:343–345`. | Yes |
| 02, 04, 08 scenario files | Compared all three JSON payloads. All use schema 10 and the same root keys. The confirmation matches the brief. The reviewed file retains the three coordinates (1.300123°, 103.820123°), (1.309123°, 103.820123°), (1.42°, 103.94°), free space, disabled terrain/buildings and file order 4000/1000/500 m. Step 08 asserts the suggested filename `festival-radio-plan.json`. See `src/App.tsx:155–179` and `src/lib/state.ts:238`. | Yes |

## UX issues

- Steps 05–06 put Link margin, Interference margin and Status beyond the initial horizontal view even at 1440 px. The officer sees which site is strongest before seeing which sites meet the target. See `out/05-compare-candidate-sites.png` and `out/06-edit-and-rank-sites.png`.
- Step 03 captured a partially drawn basemap. The console log records six aborted DEM requests, with no page or console errors. The evidence does not establish a persistent tile failure.

## Wording

| Quoted text | Why it reads badly | Plain rewrite |
| --- | --- | --- |
| “RF LINK & INTERFERENCE SCREENING” | “RF” and “screening” leave the task unclear to an event volunteer. | “Check radio links and interference” |
| “Total antenna elevation” | “Total” leaves the reference height implicit. | “Antenna elevation (ground elevation + mounting height)” |
| “POL. LOSS (DB)” | The abbreviation obscures which loss is being entered. | “Loss from antenna polarization mismatch (dB)” |
| “OBSTR. LOSS (DB)” | The abbreviation hides the connection to physical obstacles. | “Loss from obstacles (dB)” |
| “INTERFERENCE MARGIN” | The label leaves the reference and the direction of the margin implicit. | “Headroom below the interference threshold (dB)” |
| “Sort by received-power rank” | The user has to translate rank into the resulting order. | “Show strongest received signal first” |
| “BORESIGHT EIRP” | Two technical terms hide what the power figure describes. | “Effective radiated power in the antenna’s strongest direction (EIRP)” |

## Steps that could not run

None.
