# Co-site planner UAT · WEB 1.17.0

## Rerun verdicts

- **09 · Pass.** The editor recorded 20 MHz/30 dB, 40 MHz/50 dB and 60 MHz/60 dB. At 45 MHz separation the pinned link uses the 40 MHz/50 dB row. [Editor values](out/09-mask-values.json), [screenshot](out/09-edit-monitor-mask.png), [pinned budget](out/11-pin-adjacent-budget.txt)
- **10 · Pass.** The accessible labels confirm +5.29 dB Acceptable link, −0.46 dB Marginal interference and +11.78/+15.86 dB Below interference threshold, in matrix order. [Labels](out/10-matrix-verdicts.json), [screenshot](out/10-mask-matrix.png)

## Summary

All 13 steps passed. The one console entry is the expected rooftop.json replacement confirmation, with no recorded fault. [Console](out/console.json)

## Bugs

None confirmed in the captured run.

## Numbers checked

From the exported fixture, the four 3D separations in expected.md order are 10, 10, 11 and 9 m. At 5800/5845 MHz the corresponding FSPL values are 67.70856, 67.77569, 68.53641 and 66.86054 dB. Each path has +4 dBi combined gain and 2 dB cable loss. The shared terms are 0.5 + 3 + 0.5 = 4 dB before the edit and 0.5 + 5 + 0.5 = 6 dB after it. Same-polarization omnis add 0 dB polarization and pattern loss. Free space adds 0 dB diffraction. The 20 MHz channels fully overlap on-channel and are disjoint at 45 MHz spacing. The disjoint path uses 30 dB in Simple and the 40 MHz row in Stepped mask. Sensitivity is −90 dBm, required desired level is −90 + 15 = −75 dBm and protected limit is −68 − 3 = −71 dBm. Sources under `src/` are `lib/sensors.ts:93–106,156–166,185–186,215–228`, `lib/isolation.ts:4–8,32–43` and `lib/rf.ts:32–41,54–70`.

| Steps and evidence in `out/` | Recomputed value | Match |
|---|---|---|
| 01 · defaults PNG/TXT | WEB 1.17.0. Default gains 12 + 15 dBi, conducted power 30 dBm and losses 1.5 + 1 + 0.5 + 3 + 0.5 = 6.50 dB. Using the captured 101.70 dB FSPL yields −51.20 dBm, 33.80 dB above −85 sensitivity and 18.80 dB above the −70 requirement. Raw/protected headroom is −13.80/−16.80 dB. Noise is −174 + 10 log₁₀(20 MHz in Hz) + 6 = −94.99 dBm, giving 43.79 dB SNR. EIRP is 30 + 12 − 1.5 = 40.50 dBm = 11.22 W. Wavelength is 0.0517 m. | Yes for the captured readouts. Flat 500 m FSPL is 101.68796 dB. Terrain-adjusted distance is unavailable in the settled capture, so its exact FSPL is unverified. The PNG caught the provisional elevation state before the TXT. See `src/data/defaults.ts:72–110`, `src/lib/isolation.ts:12` and `src/lib/calculatorExtras.ts:28–60`. |
| 02 · import TXT/PNG and 04 PNG | Four sensors of 12. Service TX serves one receiver and Adjacent TX serves zero. Service RX has one interferer and Monitor RX has two. | Yes. The import PNG caught overlapping markers before tiles settled. The later view shows all four clustered labels without a manual fit action. Auto-fit is triggered after map load/replacement and capped at zoom 16 in `src/components/map/SensorMap.tsx:272–286,309–316`. |
| 03 · simple Service RX TXT | Desired −69.70856 dBm, +5.29 dB above required. Worst single −67.77569 dBm (100%). C/I −1.93 dB versus 10 dB. | Yes. Interfered link and Possible interference. The C/I interference ceiling is −79.70856 dBm. Required reduction 11.93287 dB rounds upward to 11.94 dB, giving 20.06 dBm. At fixed losses, 10 × 10^(11.93287/20) = 39.50422 m, rounded up to 39.51 m. Switching V to H adds 15 dB isolation. |
| 04–05 · simple Monitor RX TXT and `simple-ranking.json` | Adjacent −66.86054 dBm (69.98%), Service −70.53641 dBm (30.02%). Linear sum −65.31035 dBm. | Yes. 70%/30%, Possible interference, automatic Adjacent TX first. Service TX alone exceeds −71 dBm, so reducing Adjacent TX alone cannot meet the protected limit. |
| 06–07 · switch to mask TXT and `mask-ranking.json` | Service −70.53641 dBm, Adjacent −81.86054 dBm, sum −70.22750 dBm. | Yes. Automatic order reverses to Service TX first. Pair and total are both marginal by the threshold bands. |
| 08 · masked Service RX TXT | Desired −69.70856 dBm, worst single −82.77569 dBm (100%). C/I 13.07 dB versus 10 dB. | Yes. Acceptable link and Below interference threshold. |
| 09 · editor PNG and 11 TXT | Expected 20 MHz/30 dB, 40 MHz/50 dB and 60 MHz/60 dB. Monitor coordinates round to 1.352109, 103.8198. | All three pairs match the JSON. The 50 dB applied rejection is independently shown in step 11. Coordinate fields use up to six decimal places (`src/components/map/SelectedSensorCard.tsx:108–109`). |
| 10 · matrix TXT/PNG | Service TX row +5.29, −0.46 dB. Adjacent TX row +11.78, +15.86 dB. Service total and worst single both −82.78 dBm. Monitor total −70.44 dBm. | All values and footer verdicts match. The expected cell statuses in row order are Acceptable link, Marginal interference, Below interference threshold and Below interference threshold. The desired cell has no C/I marker, as expected. All four statuses match the captured labels. |
| 11–12 · pinned drawer TXT/PNG | Adjacent remains pinned with 50 dB rejection. Shared losses rise 4.0 → 6.0 dB. Pair −86.86 → −88.86 dBm, total −70.44 → −72.44 dBm. | Yes. At step 11 the pair is below threshold while the total remains marginal. Both clear the protected limit after the edit. |
| 13 · final Monitor RX TXT/PNG | Service −72.53641 dBm (97.72%), Adjacent −88.86054 dBm (2.28%), sum −72.43633 dBm. | Yes. Service first at 98%, Adjacent second at 2%, aggregate below the −71 dBm protected limit by 1.44 dB. |

Drawer results below all match their TXT captures at displayed precision. Margins are received power minus sensitivity, raw threshold minus received power and protected limit minus received power, respectively. The meter endpoints remain −95/−55 dBm because all plotted values fit within that default span. The visible sensitivity radius around the automatically selected transmitter falls from 129 m in Simple to 103 m in Stepped mask, matching 129.19 m for Adjacent TX and 103.41 m for Service TX at the −90 dBm threshold. See `src/lib/sensors.ts:175–183` and `src/components/map/MapWorkspace.tsx:241–252`.

| Step | Pair dBm | FSPL dB | Rejection dB | Total loss dB | Link / raw / protected margin dB | Wavelength m | Power mW |
|---|---:|---:|---:|---:|---|---:|---:|
| 05 | −66.86 | 66.86 | 30.00 | 36.00 | 23.14 / −1.14 / −4.14 | 0.0513 | 2.060e−7 |
| 07 | −70.54 | 68.54 | 0 (tile omitted) | 6.00 | 19.46 / +2.54 / −0.46 | 0.0517 | 8.838e−8 |
| 11 | −86.86 | 66.86 | 50.00 | 56.00 | 3.14 / +18.86 / +15.86 | 0.0513 | 2.060e−9 |
| 12 | −88.86 | 66.86 | 50.00 | 58.00 | 1.14 / +20.86 / +17.86 | 0.0513 | 1.300e−9 |

Ranking, linear summation, contributor shares and C/I follow `src/lib/interference.ts:35–45,49–83`. Mitigation numbers follow lines 210–240 and 272–286. Matrix margins and labels follow `src/components/map/InterferenceMatrix.tsx:29–53`.

## UX issues

- At rooftop scale the four map symbols overlap even after auto-fit. The Sensors list remains usable, though its narrow rows clip receiver summaries (04 and 13 PNG).
- The avoidance drawer badge describes the pinned pair. In 11 the total still exceeds the protected limit, and its meter is farther down the drawer. A planner reading only the badge could mistake the pair verdict for the receiver verdict (11 PNG/TXT).
- The Service RX link card shows an unexplained clearance status of “unknown” in Free space, where the model skips clearance. The number beside it is 0.00 dB diffraction (03 and 08 TXT). See `src/lib/sensors.ts:185–186` and `src/components/map/SelectedSensorCard.tsx:191`.

## Wording

| Captured text | Why it reads poorly | Plain rewrite |
|---|---|---|
| “C/I -1.93 dB · Required 10.00 dB” (03) | The abbreviation hides what is being compared. | “Signal-to-interference ratio: −1.93 dB. This receiver needs at least 10.00 dB.” |
| “Avoidance: every transmitter is assessed as interference.” (04) | Passive phrasing leaves the scope unclear. | “In Avoidance mode, every transmitter counts as interference at this receiver.” |
| “Strongest (re-ranks as you edit)” (05, 07) | “Strongest” could mean transmit power, and “re-ranks” obscures what changes. | “Automatically show the strongest signal at this receiver” |
| “Simple (ACR)” (06) | The acronym leaves the rejection rule unexplained. | “Fixed rejection for non-overlapping channels” |
| “Default frequency applies to sensors using the scenario default. Each sensor has its own bandwidth; receivers keep both ACR and mask settings when the model changes. Receivers can override the protection margin. Antenna gains and cable losses belong to each sensor.” (06) | The first sentence repeats “default,” and the rest compress several independent settings into one block. | “Sensors use this frequency unless you set their channel separately. Set bandwidth, antenna gain and cable loss on each sensor. Switching rejection models keeps each receiver’s fixed rejection and mask settings. You can also set a protection margin on each receiver.” |
| “Offset = absolute separation between the Tx and Rx channel centres (MHz). Overlapping channels use in-band overlap instead; below the first offset, the first rejection applies.” (09) | It mixes a definition with two rules and leaves “in-band overlap” unexplained. | “Offset is the difference between the transmit and receive channel centres, in MHz. If the channels overlap, rejection depends on how much of the transmit channel falls inside the receive channel. For separate channels closer than the first offset, use the first row’s rejection.” |
| “Interference matrix — desired: fade-adjusted link margin; interferer: protected margin. Select a cell to inspect its link budget.” (10) | The two margin formulas are hidden behind shorthand. | “For a desired link, the cell shows received power minus the required signal level. For an interferer, it shows the protected limit minus received power. Select a cell to see its link budget.” |
| “Extra loss on every pair; per-sensor mismatch is added on top.” (12) | “Mismatch” could refer to channels, connectors or antenna polarization. | “Apply this polarization loss to every link. Any extra loss from different transmitter and receiver polarizations is added separately.” |
| “unknown · Diffraction 0.00 dB · 10.0 m 3D separation” (03, 08) | The opening word has no subject and makes a deliberate model choice look like missing data. | “Free-space model. Clearance is unchecked. The antennas are 10.0 m apart.” |

## Steps that could not run

All scripted checks were verified. Large-matrix scrolling and terrain-dependent clearance were outside this fixture.
