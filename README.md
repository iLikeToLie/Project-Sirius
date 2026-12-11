# Friis RF Link & Interference Calculator

A browser-based RF link-budget and interference-screening tool using the Friis free-space model. **Web Version 1.17.1** is based on **workbook Version 3**. The Singapore Link workspace plans multi-transmitter interference (1.9.0, live since 3 November; see [the review record](docs/INTERFERENCE_AVOIDANCE_REVIEW.md)) and, from 1.10.0, lets building heights block paths. Web 1.11.0 is a polish release (responsive navigation, a tidier map workspace, the drawer Rx power meter and faster map updates), merged to `main` as PR #14 and live. Merges to `main` deploy to GitHub Pages. Web 1.12.0 (directional antennas) and 1.13.0 (custom antenna patterns and templates) are merged and live. **Web 1.14.0** (PR #19) improves the single-link Calculator with protection margin, loss breakdown, copy budget, noise and SNR, EIRP, solve-for, budget waterfall, Fresnel clearance, sensitivity, and channel and polarization inputs. **Web 1.15.0** (PR #20) redesigns the Calculator into Model inputs, a results rail and a tabbed Analysis panel. **Web 1.15.1** fixes issues from a user acceptance test: number fields no longer round a value you did not edit, avoidance receivers show their strongest interferer, and Reset, Import and sensor delete ask before discarding work. **Web 1.16.0** makes answers consistent: the Calculator judges a map link by its role in the workspace and states the result in plain words, one EIRP limit caps every transmitter’s power range and Solve, and the Placement layer checks served-link C/I. **Web 1.17.0** smooths the workflow: the map fits the sensors on load and import, a Tilt toward target button sets downtilt from antenna heights, the Guide has a glossary, and phones get sticky navigation, a readable Placements table and clearer sweep charts. **Web 1.17.1** follows a second user acceptance test: fix suggestions respect the EIRP limit, the Calculator says Waiting for data while terrain loads, clearance is shown in words, help text and the Guide are plainer, and the keyboard, screen reader, phone and map-fit issues from the test are fixed.

**Live calculator:** [iliketolie.github.io/Project-Sirius](https://iliketolie.github.io/Project-Sirius/)

## Web calculator features

- Main link-budget calculator with FSPL, wavelength, received power, total losses, link margin, interference-threshold margin, and screening status.
- Standalone Calculator inputs are saved with the scenario. Choose Linked to workspace for live pair edits, pull a frozen snapshot, or review and confirm a push to the active pair. Sweeps and placements follow Calculator mode.
- Link-objective toggle for **Desired communication** versus **Interference avoidance**, with status logic appropriate to each use case.
- Dynamic Tx-to-Rx graphic with antenna symbols, stylized beams, distance, endpoint power and gain, cable losses, propagation losses, status animation, receiver thresholds, and an Rx power meter.
- Objective-aware Rx meter: desired communication compares received power with sensitivity and the required receive level; interference avoidance compares it with sensitivity and the interference threshold. Both show the protected limit.
- The Calculator results rail and Analysis panel show raw and protected interference limits, headroom and a separate Marginal interference verdict. It breaks out manual and map-derived losses for the active pair and copies the link budget as plain text. Thermal-noise and SNR estimates include a threshold preview from I/N. Tx power, boresight EIRP and Rx power are shown in dBm, mW and W, with an optional user-defined EIRP limit.
- Link workspace on a map of Singapore (OneMap Grey with hillshading): place up to twelve sensors, each switchable between transmitter and receiver; drag, nudge or type their positions.
- Antennas tab (web 1.12.0): a library of up to 24 antenna models. Omni (the built-in default) uses each sensor's own gain; sector models set their own gain, horizontal and vertical 3 dB beamwidths and front-to-back ratio, with a polar plot. Each sensor has an azimuth, downtilt and optional Aim at that tracks another sensor. The pattern loss (3GPP TR 36.814) applies to every Tx-Rx pair, the coverage map and the interference and placement layers. The map shows a beam wedge and a handle to rotate a sector sensor. Web 1.13.0 adds custom point-table patterns with JSON and MSI import, and a New model menu of 23 illustrative templates (omni, sector, directional, dish) with a hover preview.
- Per-receiver objectives: each receiver has a set of desired transmitters (Auto picks the nearest), judged for communication with one Rx meter bar each; every other transmitter is judged for interference; links and above-threshold interference are drawn on the map.
- Terrain diffraction (ITU-R P.526 Bullington knife edge, 4/3 Earth radius) over ALOS AW3D30 ground, with a radial coverage map for the selected transmitter (acceptable, weak, interference) using its linked receiver's settings, computed in a web worker and drawn as a continuous signal gradient or as threshold bands. A Free space model option remains, with free-space range rings shown only in that model.
- Calculator target solving for range, Tx power and gain with losses held fixed, a link budget waterfall, manual and map-based Fresnel clearance, and per-input headroom sensitivity. Optional channel and polarization settings add frequency rejection and polarization loss to the manual link budget. The operating frequency drives FSPL, while channel centres are used only for rejection. Linked pairs display their Link workspace settings.
- Workspace default objective (Desired / Avoidance) with per-receiver overrides, a frequency-scaled transmit animation, compact collapsible cards, and a Link-budget drawer holding every Calculator input and result plus a path-profile chart.
- Receiver interference assessment with aggregate power (default for avoidance receivers), worst single interferer (default for desired receivers), an adjustable 3 dB protection margin, contributor shares and unknown-path flags. Interferers within 3 dB below the threshold now read **Marginal interference**; desired links below their required C/I read **Interfered link**.
- Per-transmitter allowed power ranges and fix suggestions, plus a clickable Tx × Rx interference matrix in the drawer.
- Per-sensor frequency overrides, bandwidth and polarization (V, H, RHCP, LHCP); simple ACR or stepped-mask receiver rejection, an adjustable fixed XPD, and a noise-floor helper for setting interference thresholds. Frequency defaults to the shared setting.
- Range, total Interference and transmitter Placement map layers. Placement classifies cells as Recommended, Safe, Marginal, Unsafe or Unknown against fixed victim and served receiver sets.
- Buildings (web 1.10.0): a Buildings switch makes building heights block paths under terrain diffraction, with each sensor on its roof or at street level, a footprint layer shaded by height, and buildings in the path profile. Heights come from Overture Maps (OpenStreetMap heights and storeys) and the NUS Urban Analytics Lab HDB model, with class defaults where neither has one.
- Antenna elevation = ground (+ roof, when on a building) + height above ground.
- Distance sweep with received-power, sensitivity, and interference-threshold curves.
- Antenna-gain sweep with a Tx/Rx selector and three editable comparison distances.
- Ten-row placement comparison with editable gains, distances, losses, rankings, and statuses.
- Automatic device-local saving plus JSON scenario import/export (schema 11). Older files receive defaults for new fields; schema 6 files open with buildings off, and every sensor from a file before schema 8 starts on the Omni antenna model. Received powers are preserved with default frequency and polarization; interference statuses can change under the new margin and aggregation defaults. Scenarios from 1.5.0 and earlier open with the terrain model; 1.4.0 and earlier open as two map sensors with terrain elevation off.
- Responsive layout for desktop, tablet, and mobile browsers.
- Mission-control interface with monospaced editorial typography, deep-space surfaces, solar-amber emphasis, compact instrument controls, and accessible status colours.
- Automated tests against known Version 3 workbook results.

The objective toggle changes status interpretation only; it does not change the Friis power calculation. The web version intentionally does **not** include the Version 4 antenna-pattern and off-axis-gain model.

The Calculator evaluates one Tx-to-Rx link. In linked mode its frequency comes from the active transmitter, and it shows manual Other loss separately from map-derived losses. The vertical pattern loss uses both antenna elevations. A standalone snapshot folds those derived losses into Other loss and records the source pair and pull time. Placement terrain fields use reciprocal paths computed from the receiver side, an approximation. Frequency isolation uses rectangular in-band overlap plus ACR or mask rejection outside overlap; it does not model transmitter spectral leakage. XPD is a fixed input (15 dB by default), not a prediction of polarization isolation along a real path.

## Run locally

Prerequisites: Node.js 22 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

The building tiles in `public/buildings/` are derived from Overture Maps buildings and © OpenStreetMap contributors under the ODbL, which also covers the tiles; rebuild them with `python3 scripts/buildings/build_buildings.py --hdb3d hdb.json` (see the script header).

The terrain tiles in `public/dem/` are generated from JAXA AW3D30 and committed. To rebuild them, put the AW3D30 v4 tiles `N001E103.zip` and `N001E104.zip` (JAXA, free registration) in `Map/` and run `pnpm dem:build`.

To verify and build the production site:

```bash
pnpm test
pnpm build
```

## Deployment

Pushing to `main` runs the GitHub Actions workflow in `.github/workflows/deploy-pages.yml`. It tests the RF calculation engine, builds the static site, and deploys the `dist` output to GitHub Pages.

## Workbook releases

The repository retains the four Excel releases and [VERSION_HISTORY.txt](VERSION_HISTORY.txt). The source used for the web implementation is [Friis_RF_Link_and_Interference_Calculator_v3.xlsx](Friis_RF_Link_and_Interference_Calculator_v3.xlsx).

## Engineering scope

This calculator is for preliminary engineering analysis. Friis assumes free-space propagation and antenna gains in the direction of the other antenna. The map needs an internet connection; map data ©OneMap Singapore ODL v1.0, elevation ©JAXA, ALOS World 3D-30m (AW3D30). In terrain mode a single Bullington knife-edge diffraction loss is added per path; building heights, clutter, foliage, rain and multipath are not modelled. It does not replace detailed propagation modelling, antenna-pattern analysis, coordination studies, or field measurements. A threshold exceedance is a screening flag, not proof of harmful interference.

### Light basemap

The map selector offers **Light**, **OneMap** (the default), and **Plain terrain**.
Light uses a locally maintained, recoloured copy of [OpenFreeMap Liberty](https://tiles.openfreemap.org/styles/liberty), copied on 31 October 2026 to `public/styles/sirius-light.json`.
Vector tiles and fonts are served by OpenFreeMap; the original sprite URL is retained as provenance, but icons are removed and no sprite download is needed.
The map credits OpenFreeMap, OpenMapTiles and OpenStreetMap while Light is visible.
Light's geometry sits below hillshade and RF overlays; its labels sit above them.
Parks are muted to distinguish them from RF coverage. Buildings are flat footprints.
The preference is remembered on this device. Repeated provider errors (three per selection),
or a source still loading after 15 seconds, switch to OneMap and display a notice.
Selecting Light again retries it. Elevation data and RF calculations are independent of this choice.
