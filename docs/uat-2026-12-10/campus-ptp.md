# Campus point-to-point UAT · Web 1.17.0

## Rerun verdicts

**02 · Pass.** Auto-fit brought both markers into the viewport without a camera action. The settled screenshot shows orange Tx and blue Rx wedges with both markers unselected. The DOM records 90°/270° rotation, 22% fill and unobscured centers. The step assertion confirms zero rotation handles. [Screenshot](out/02-import-campus-and-inspect-both-wedges.png), [geometry](out/02-import-campus-and-inspect-both-wedges.txt), [steps](out/steps.json)

## Summary

All 12 steps passed with empty diagnostics. The wedge report did not reproduce. The aligned budget and flat clearance matched, and Workspace and Calculator agreed when the objective changed.

## Bugs

**0 confirmed APP BUGs at any severity.**

## Numbers checked

| Evidence | Recomputations and comparison |
| --- | --- |
| [01](out/01-open-workspace-and-check-default-fit.txt) | WEB 1.17.0 and two default Omni antennas in view, with no wedge or handle. Default models and names follow `src/data/defaults.ts:36–75`. The screenshot's −51.20 dBm is consistent with the default 500 m nominal budget (30 + 12 + 15 − 101.69 − 6.50 ≈ −51.19 dBm). The capture lacks the default terrain samples needed to resolve the remaining 0.01 dB. |
| [02](out/02-import-campus-and-inspect-both-wedges.txt) | With the fixture's 60° sector, 90° offset gives 27 dB before the 25 dB cap at each end. Subtract 50 dB from the 7 + 14 + 14 − 101.6963 − 2.50 budget to get −119.20 dBm, below −85 dBm sensitivity. The observed text matches this calculation and says No link. |
| [03](out/03-aim-and-tilt-the-transmitter.txt)–[05](out/05-inspect-wedge-visibility-and-selected-handle.txt) | The cards match 1.298123°/103.773456° and 1.302623°/103.773456°, 20 m/10 m AGL, 14 dBi each, 7 dBm Tx, and 1.5/1 dB cable loss. Shared longitude gives 500.37786 m horizontal distance and bearings 0°/180°. The 10 m drop gives −1.14490°/+1.14490° elevation toward the far end. The tilt control negates and rounds to +1.1°/−1.1° as observed. The 34 px, ±30° wedge rounds to the logged SVG path at 72 px viewbox size and rotates by azimuth at north-up. Step 03's −94.20 dBm still includes 25 dB Rx pattern loss. Geometry and pattern formulas are in `src/lib/geo.ts`, `src/lib/antenna.ts:119–159`, and `src/components/TiltTowardTarget.tsx:30–43`. |
| [06](out/06-read-the-aligned-flat-ground-link-budget.txt)–[07](out/07-check-linked-calculator-and-fade-margin.txt) | At 5.8 GHz, wavelength 0.05168835 m, 3D distance 500.47778 m and FSPL 101.69626 dB match 0.0517 m, 500.48 m and 101.70 dB. Residual vertical offset 0.04490° at each end gives 0.000756 dB combined, displaying as 0.00 dB. Cables total 2.50 dB, with zero diffraction (LOS), rejection and polarization loss. Running budget levels are 7.00 → 5.50 → 19.50 → −82.20 → −83.20 → −69.20 dBm with pattern deductions rounding to −0.00. Both panels match −69.20 dBm (1.203e−7 mW), 15.80 dB margin, −70.00 dBm required (−85 + 15) and 0.80 dB above target, Acceptable link. Raw/protected headroom are 4.20/1.20 dB. EIRP 19.50 dBm is 0.089125 W. Noise at 20 MHz with 6 dB noise figure is −94.99 dBm, giving 25.79 dB SNR. The drawer's “1° below/above” describes the angle from the horizon, including when the beam tilt compensates it (`src/components/map/LinkBudgetDrawer.tsx:18–25`). Budget formulas in `src/lib/rf.ts:32–71`, `src/lib/sensors.ts:185–231`, `src/lib/calculatorExtras.ts:28–55`, and `src/lib/isolation.ts:10–13`. |
| [08](out/08-read-linked-flat-ground-clearance.txt) | 17 intervals at the 30 m setting. Sample 11 is 323.77391 m from Tx. Ray 13.52941 m minus 0.00337 m Earth bulge, divided by the 2.43035 m first Fresnel radius, gives 556.55%, Pass. The chart shows the direct ray and 60% envelope. See `src/lib/propagation.ts:23–67` and `src/lib/calculatorExtras.ts:309–329`. |
| [09](out/09-compare-terrain-clearance-without-buildings.txt)–[11](out/11-read-calculator-clearance-with-live-data.txt) | The 502.47 m displayed 3D distance implies ≈45.8 m endpoint height difference and ≈5.23° path elevation magnitude. Accounting for the retained ±1.1° tilts gives ≈6.40 dB pattern loss from rounded distance, consistent with 6.39 dB from the source's unrounded inputs. FSPL is 101.73 dB, and 2.50 + 6.39 gives 8.89 dB system losses. The budget gives −75.62 dBm (2.743e−8 mW), 9.38 dB margin, 5.62 dB short of the −70 dBm target, and 19.37 dB SNR. Both workspace captures and Calculator agree. The [terrain-only PNG](out/09-compare-terrain-clearance-without-buildings.png) shows ground, ray and envelope. The [buildings PNG](out/10-enable-buildings-and-inspect-the-linked-profile.png) adds the Buildings trace while loss stays at 0.00 dB diffraction (LOS). Street mounts omit the contiguous run of matching building height at each end per `src/lib/propagation.ts:23–46`. With 101 intervals at the 5 m setting, sample 93 is 460.74397 m with a 1.37344 m radius. The shown 138.62% implies a 1.904 m gap, above the 0.824 m required for Pass. Exact live elevation, building heights, limiting index and clearance percentage cannot be independently replayed from the plotted profiles alone. No tile warning appears in these captures. |
| [12](out/12-switch-workspace-objective-and-compare-calculator-verdict.txt) | Avoidance is pressed in Workspace and Interference avoidance is pressed in Calculator. The raw threshold of −65 dBm minus 3 dB protection gives −68 dBm. At −75.62 dBm, headroom is 10.62 dB to the raw threshold and 7.62 dB to the protected limit. Both Objective badges say Below interference threshold, as expected by `src/lib/interference.ts:39–43` and `src/lib/activeLink.ts:16–21`. |

## UX issues

- In [04](out/04-aim-and-tilt-the-receiver.png) and [05](out/05-inspect-wedge-visibility-and-selected-handle.png), the short, translucent wedge is easy to miss over the coverage overlay. The south-pointing Rx wedge also overlaps its label and handle. The overlay is separate from the sector wedge.
- The one-time tilt stayed fixed after enabling terrain, while the horizontal aim remained tracked. The 6.39 dB of live pattern loss shows why the workflow benefits from clear wording about when tilt is recalculated.

## Wording

| Quoted text | Why | Plain rewrite |
| --- | --- | --- |
| “Sets downtilt to 1.1°. This updates downtilt once. Later moves keep the applied tilt.” | Repeats the action and leaves what moves implicit. | “Tilt down 1.1° toward the target. The tilt stays fixed if either antenna moves.” |
| “Sets downtilt to −1.1°. This updates downtilt once. Later moves keep the applied tilt.” | The negative downtilt sign obscures that the antenna moves up. | “Tilt up 1.1° toward the target. The tilt stays fixed if either antenna moves.” |
| “From north, clockwise” | Leaves the reference and direction as fragments. | “Measure clockwise from north.” |
| “Tx 0° off axis, 1° below · Rx 0° off axis, 1° above” | “Below” and “above” have no stated reference and can be mistaken for residual tilt error. | “Both antennas point along the link horizontally. The path is 1° below the horizon at the transmitter and 1° above it at the receiver.” |
| “CLEARANCE AS % OF F1” | F1 is unexplained shorthand. | “Clearance as a percentage of the first Fresnel radius” |
| “LIMITING OBSTRUCTION” | The label implies a blockage even when the path passes. | “Point with the least Fresnel clearance” |
| “Clearance: los · terrain and buildings” | Exposes a lowercase status code. | “Clear line of sight with terrain and buildings included” |
| “TO PROTECTED LIMIT” | The direction of the difference is implicit. | “Headroom below the protected limit” |

## Steps that could not run

All 12 steps were verified. Exact live terrain and building clearance could not be independently recomputed from the captured samples. The original missing-wedge conditions remain unknown.
