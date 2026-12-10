# Backlog: Link workspace

Items recorded from review of the live site (web 1.6.0). Not yet implemented.

## Decisions

- **Item 1:** keep one OneMap map with labels hidden if OneMap offers a label-free style. If it does not, switch to another basemap, visually only. The JAXA elevation data must remain in either case.
- **Item 3:** the Rx meter shows one bar per desired transmitter, sorted from best to worst link.

## 1. Restyle the basemap — partly done in 1.8.0 (Plain terrain option; a label-free street basemap is still open)

- **Problem:** the OneMap Grey basemap shows road names and MRT lines, which clutter the workspace.
- **Want:** a cleaner map aesthetic without labels or transit lines. Keep one OneMap map if possible. Otherwise use another basemap, visually only. JAXA elevation must remain as the terrain source and hillshade.

### Findings (checked 2026-10-27)

- **OneMap:** the current `Grey` tile (`https://www.onemap.gov.sg/maps/tiles/Grey/{z}/{x}/{y}.png`) is a raster with road names and MRT lines baked in. Hiding them is not possible on the client. `docs.onemap.sg` did not resolve when checked, so I could not confirm whether OneMap publishes a label-free style. **Unverified; check the OneMap developer portal before relying on it.**
- **Protomaps (open source, OSM data):** `@protomaps/basemaps` builds a MapLibre style with `layers(source, flavor, options)`. Labels are added only when a `lang` option is passed; `labelsOnly` draws labels alone. Omitting `lang` should give a geometry-only basemap with no text, so no glyph server is needed. Data comes from a PMTiles file, which can be a Singapore extract. Attribution: Protomaps and © OpenStreetMap. **To verify:** that omitting `lang` removes all symbol layers in the installed package version.
- **OpenFreeMap (open source, OSM data):** a free public instance with no key, styles `liberty`, `bright`, `positron`, `dark`. Labels are in symbol layers that could be removed from a style JSON. The public service is provided as-is and may change, so self-hosting is safer for a long-lived app. **To verify:** the style JSON contents and the terms.

### Recommended plan

1. Verify OneMap's options first (a short check). If a label-free OneMap style exists, use it and stop here.
2. Otherwise use Protomaps: build a Singapore PMTiles extract, self-host it with the app (or a static file in `public/`), and style it with `@protomaps/basemaps` using a light or grayscale flavor and no `lang`.
3. Keep the existing `hillshade` layer on the JAXA DEM source, unchanged.
4. Keep the attribution for the chosen basemap and for JAXA.
5. Check the rendered result at the zoom levels the workspace uses (10.5 to 19) and in dark mode, and compare with the existing canvas colours.
- **Notes:** the basemap is the `onemap` raster source in `src/components/map/SensorMap.tsx` (`ONEMAP_TILE_URL`). Options to evaluate: a label-free OneMap style if one exists, a different tile provider (check its terms and attribution), or a plain canvas-coloured background with only the terrain hillshade. The JAXA hillshade and the ©OneMap attribution must stay correct for whichever base is chosen.

## 2. Hide range circles in terrain mode — done in 1.7.0

- **Problem:** the green and red dashed range rings around a transmitter are free-space reference ranges, so they no longer mean anything once terrain diffraction is on.
- **Want:** the dashed rings turn off when the propagation model is terrain diffraction. Keep them in free-space mode.
- **Notes:** the rings are the "free-space reference ranges" in the coverage layer (see `SensorMap.tsx` and `SelectedSensorCard.tsx`). Gate them on the scenario's propagation model.

## 3. One receiver linked to multiple transmitters — done in 1.7.0

- **Problem:** each receiver currently has one intended transmitter, so it can link to only one.
- **Want:** a receiver can receive from several transmitters, as in real comms (for example, listening to several stations). Each receiver should be able to choose its set of desired transmitters.
- **Notes:**
  - Today each receiver has one intended transmitter, the nearest by default, and every other transmitter it hears is judged for interference. This needs a change to the data model (`src/types.ts`, scenario schema and migration from 1.4.0/1.5.0/1.6.0 files in `src/lib/state.ts`) and to the link evaluation in `src/lib/sensors.ts`.
  - Rx meter: one bar per desired transmitter, sorted from best to worst link.
  - Decide whether a transmitter heard by a receiver counts as desired or interference when it is in the desired set.

## 4. Show distance on desired-link lines — done in 1.8.0

- **Want:** in desired-communication mode, each link line drawn on the map shows its distance as a label.
- **Notes:** the lines are the `intended` links from `MapLink` in `SensorMap.tsx`. Show the label at the midpoint, in the same units the workspace already uses (check the existing distance formatting before choosing km or m).

## 5. Rx power meter in the Link budget tab — done in 1.11.0 (branch)

- **Want:** add the Rx power meter graphic to the Link budget drawer at the bottom, as in the reference below.
- **Reference (from the review screenshot):**
  - Title "Rx power meter" with the current value "-74.24 dBm" in bold blue on the right.
  - A horizontal bar with a scale from -95 dBm (left) to -55 dBm (right). The filled portion goes from the left to the current level, with a dark-to-blue gradient.
  - A blue tick at the sensitivity level (-85 dBm) and a red tick at the interference level (-65 dBm).
  - Labels under the bar: "Sensitivity -85.00 dBm" in blue on the left, "Interference -65.00 dBm" in red on the right.
- **Notes:** this is the same meter that already exists for the active link. Check that the link budget drawer's meter matches the reference, including the objective-aware reference lines (desired vs avoidance). The screenshot file is in a temporary folder that the session cannot read, so it is not copied into the repo.

## 6. Link settings: number fields and frequency scale — done in 1.8.0

- **Problem:** in the Link settings card, the spinner arrows of the number inputs sit on top of the values, so the Polarization, Environment and Other dB fields cannot show their numbers (the first digit is hidden). The fields are too narrow for the value plus the unit and spinner.
- **Problem:** the operating frequency slider's scale labels (1 MHz, 1 GHz, 100 GHz) do not match the slider's position. The 2 GHz thumb sits well past the midpoint, so the scale looks wrong. Check whether the slider is logarithmic and, if so, label it to match.
- **Want:** every value is fully readable, with the spinners hidden or moved clear of the digits and the unit kept visible. The frequency slider and its labels agree, so a reader can place any value on the scale.
- **Notes:** the card is `src/components/map/LinkSettingsCard.tsx` (the scale labels are the `range-scale` element). Check the same fields in the Link budget drawer and the Calculator tab for the same overlap.

## 7. Interference avoidance for multi-transmitter planning — done on feature branch (web 1.9.0)

- **Want:** someone placing several transmitters can keep their own receivers free of interference and avoid pushing other receivers over their limits.
- **Plan:** `docs/superpowers/plans/2026-11-02-interference-avoidance.md`, on branch `feature/interference-avoidance`.
- **State (2 Nov):** items 7a–7k implemented and whole-branch review (Task 16) complete on `feature/interference-avoidance`; merge and deployment remain pending. See `docs/INTERFERENCE_AVOIDANCE_REVIEW.md` for fixes, evidence and two deferred minor findings.
- **Decisions (2 Nov):** aggregate interference is on by default for avoidance receivers only; the protection margin defaults to 3 dB and is user-adjustable; both frequency rejection models are built behind a toggle; per-sensor polarization is included.
- **Items:**
  - [x] 7a. Aggregate interference (power sum per receiver).
  - [x] 7b. Protection margin and a Marginal interference status.
  - [x] 7c. C/I check on desired links (Interfered link status).
  - [x] 7d. Allowed power range per transmitter.
  - [x] 7e. Tx × Rx interference matrix in the drawer.
  - [x] 7f. Fix suggestions (power, distance, frequency and polarization).
  - [x] 7g. Sensor cap raised from 6 to 12.
  - [x] 7h. Per-sensor frequency and bandwidth, with simple ACR and stepped-mask rejection models.
  - [x] 7i. Interference threshold derived from the noise floor.
  - [x] 7j. Per-sensor polarization with cross-polar discrimination.
  - [x] 7k. Map layers: total interference, and safe placement for a transmitter.

## 8. Directional antennas — done (web 1.12.0, merged)

- **State (16 Nov):** built on branch `claude/practical-turing-nywbaj`, pending review; not yet merged. Design and decisions: `docs/superpowers/specs/2026-11-16-directional-antennas-design.md` (sections 9 and 10 supersede earlier sections; section 11 lists what was built).
- **Want:** azimuth, beamwidth and front-to-back ratio per sensor, so antennas can be pointed away from victim receivers.
- **Notes:** pattern loss would apply per Tx–Rx pair and per coverage radial in `computeCoverage`. The web app deliberately left out the workbook Version 4 antenna patterns, so this needs its own design pass before it is planned. Kept out of item 7 by decision on 2 Nov.

## 9. Building heights and clutter — merged (web 1.10.0, PR #12, 8 Nov)

- **Want:** buildings block links like terrain does, for urban Singapore paths. Chosen as the next feature in the project hub (decision D1, 6 Nov), starting with a search for open height data.
- **State (8 Nov):** data-source research done and a design drafted in `docs/superpowers/specs/2026-11-08-building-heights-design.md`. Best open option: Overture Maps buildings (ODbL; OSM heights and storeys cover 32.6 % of footprint area) plus HDB storey counts from data.gov.sg. The bundled AW3D30 DSM carries only a few metres of building mass, so heights can be added to it directly.
- **Decisions (8 Nov, hub D6–D8):** class-default heights for footprints with none; per-sensor mount, roof by default; buildings off by default.
- **Built (8 Nov):** merged to `main` as PR #12; see VERSION_HISTORY web 1.10.0. UI fixes followed in PR #13 (9 Nov).
- **Open:** join HDB Property Information (`max_floor_lvl`) from data.gov.sg to cover HDB blocks built after 2019 (the NUS model is from 2019; data.gov.sg is blocked from cloud sessions). Multi-edge diffraction for urban paths. A light-theme check of the footprint layer.

## 10. Single-link Calculator improvements — done (web 1.14.0, PR #19)

- **Decision (30 Nov):** keep improving the Calculator for one Tx and one Rx. Aggregation, matrices, placement layers and desired-transmitter sets stay in the Link workspace.
- **Work items:**
  - [x] 10a. Protection margin and Marginal interference status. (built on `claude/epic-franklin-vhndjg`)
  - [x] 10b. Loss breakdown that names the active Tx and Rx. (built on `claude/epic-franklin-vhndjg`)
  - [x] 10c. Copy the link budget. (built on `claude/epic-franklin-vhndjg`)
  - [x] 10d. Solve for range, power or gain.
  - [x] 10e. Noise floor and SNR. (built on `claude/epic-franklin-vhndjg`)
  - [x] 10f. EIRP and power units. (built on `claude/epic-franklin-vhndjg`)
  - [x] 10g. Link budget waterfall.
  - [x] 10h. Fresnel clearance and path profile.
  - [x] 10i. Per-input sensitivity.
  - [x] 10j. Channel and polarization inputs.

## 11. Calculator redesign — done (web 1.15.0, PR #20, live)

- **Decision (30 Nov):** direction B from the concept (https://claude.ai/artifact/Nr1zJqmJn4Sq3L6jHjQ6Sr): inputs move into Model inputs, a sticky results rail shows both verdicts, and a tabbed Analysis panel remembers its tab, with a scrolling tab strip on phones. Plan: `docs/superpowers/plans/2026-11-30-calculator-redesign.md`.
- **Possible follow-up:** direction C, the Live link view drawn as the budget waterfall.

## 12. User acceptance test follow-ups (from live 1.15.0, 2 Dec 2026)

Five simulated users (co-site planner, campus point-to-point engineer, event radio officer, spectrum analyst, first-time phone user) ran the live site. No calculation errors were found (about 70 hand checks matched). The plan was cross-reviewed by Codex against the source.

- **Done in web 1.15.1:** untouched number fields no longer rewrite rounded values (coordinates, shared frequency, azimuth, Calculator distance); full precision for coordinates and channel inputs; avoidance receivers show their strongest interferer; Reset, Import and sensor delete confirm; "No feasible power" wording and a pattern-loss warning on the transmitter power range.
- **Done in web 1.16.0:** the linked Calculator takes its objective and verdict from the workspace (the toggle edits the receiver); a plain-language result summary; one scenario-wide EIRP limit (existing `calculator.eirpLimit*` fields) caps the power range and Solve and blocks Recommended placements; the Placement layer checks served-link C/I; shared-loss total chip; mitigation order and impractical-separation text; copied budget adds EIRP, positions and clearance; stepped-mask Offset defined.
- **Done in web 1.17.0:** map fit on load and import (camera kept across tabs), pan to a typed off-screen position, 6-decimal coordinates; downtilt on the map card and Tilt toward target; Guide glossary; sticky phone navigation and compact landscape header; phone Placements table (sticky columns, readable labels, rank sort view); sweep Required level line and dash styles; scrollable matrix; coverage worker recovery with Retry; Solve range loading status and Retry.
- **Investigated in 1.17.0:** the "stale Range" report is the deliberate reprojection of the last result while a new one computes (Refining is shown), so it stays. The only persistent stale case, a worker failure, is fixed. Still to reproduce:
  - The sector beam wedge was not seen.
  - The last edit may be lost when the page closes quickly.
- **Done in 1.17.0 (cosmetic):** latitude and longitude show six decimals.

## 13. Calculator: standalone or linked to the workspace — planned for web 1.18.0

- **Request (user, 2 Dec 2026):** the Calculator should not sync to the Link workspace automatically. Today it always shows, and edits, the workspace's active pair whenever the map has a transmitter and a receiver, which the default scenario does. The user wants it usable either as an extension tab of the workspace or as a standalone calculator, with buttons that pull settings from, or push them to, the workspace.
- **Current behaviour (code):**
  - `activeLinkDetails` (`src/lib/activeLink.ts`) uses the active map pair whenever one exists.
  - Linked inputs are read-only or write through to the sensors (`applyInputEdit`).
  - Since 1.16.0 the objective toggle also writes to the receiver.
  - `state.inputs` doubles as the workspace's shared settings (frequency and the shared polarization, environment and Other losses) and as the Calculator's manual inputs.
- **Proposed design:**
  - **Mode switch** in the Calculator header: **Standalone** or **Linked to workspace** (showing the pair name).
    - Linked keeps today's behaviour.
    - Standalone shows no pair, makes every input editable, uses the manual objective toggle, and never writes to the map.
  - **Separate standalone inputs.** Standalone needs its own input set, for example `calculator.standalone: LinkInputs` plus the manual channel and noise settings. Without it, editing the standalone Calculator would change the workspace's shared frequency and losses. This needs a schema bump to 11, with older files migrating to their current behaviour.
  - **Pull from workspace** (Standalone): copy the active pair's resolved values into the standalone inputs as a frozen snapshot:
    - power, gains (including pattern loss), cable losses, distance, frequency, sensitivity, thresholds and fade target;
    - the map-derived diffraction, rejection, polarization and pattern losses, folded into a labelled "derived from workspace" Other loss;
    - the objective, from the pair's role.

    Show which pair it came from and when.
  - **Push to workspace** (Standalone): write the editable fields back to the chosen Tx and Rx sensors, after a confirmation that lists each change (old → new). These fields are Tx power, Tx and Rx gain where the antenna model is omni, cable losses, sensitivity, interference threshold, fade target, and frequency as a per-sensor override. Distance is pushed only if the user ticks "move Rx along the bearing" (the existing slant-range edit). Derived losses are never pushed. Disable Push when no pair is chosen.
  - **Sweeps and Placements** follow the Calculator's mode.
- **Decisions (user, 2 Dec 2026):**
  1. The Calculator starts in **Standalone**, and the last choice is remembered. The mode is a device-local view preference (`usePref`), not a scenario field, so it applies to every file. The standalone inputs themselves are scenario data (schema 11).
  2. Pull is a one-off snapshot; it does not follow map changes. Linked mode is the live view.
  3. Push to a sensor on a directional model writes power, losses and thresholds, and skips the gains with a note.

## 14. User acceptance test of live 1.17.0 (10 Dec 2026)

Seven simulated users drove the live site: the five from item 12 plus a keyboard-only user and a compliance reviewer. Codex wrote each user's Playwright script and judged the results against the source; Claude ran the scripts, because Chromium cannot start inside Codex's sandbox. After script fixes and reruns, 80 of 81 steps passed (the 81st is a file-picker harness timeout). 65 numbers were recomputed by hand and all matched. Full reports: `docs/uat-2026-12-10/` (start with `SUMMARY.md`).

- **Open reports from item 12:** neither reproduced. Both sector wedges show on unselected sensors after import. An edit survived a page close 18 ms later in iPhone 13 emulation; a real iPhone tab close is still untested.
- **Fixed in web 1.17.1 (UAT fixes by Codex, checked by Claude):** UAT-01, UAT-03, UAT-04, UAT-05, UAT-06 and UAT-07.
- **Confirmed bugs (fixed, list kept for reference):**
  - UAT-04 (moderate): Placement classes are colour-only, with no accessible readout.
  - UAT-05 (moderate): the selected-sensor tabs ignore arrow keys and lack tabpanel semantics.
  - UAT-06 (moderate): confirming a sensor delete drops keyboard focus to the page.
  - UAT-01 (low): the phone Placements table clips "Tower sector A" and "B" to the same text.
  - UAT-03 (low): after import, the Link budget drawer covers a marker label.
  - UAT-07 (low): gain sweep curves differ only by colour.
- **Fixed in web 1.17.1 (on `claude/epic-franklin-vhndjg`, not merged):** UAT-09 (power advice now respects the EIRP limit), UAT-02 ("Waiting for data" while path data loads) and UAT-08, the Guide overstated how Solve applies the EIRP limit. The same branch rewrites the help text, warnings and confirm prompts that the users flagged, using the humanizer rules (see `docs/HANDOFF.md`).
- **Labels (decided 10 Dec):** the flagged short labels were fixed in 1.17.1 ("Pol. loss", "Obstr. loss", "Set to max", "Simple (ACR)", raw clearance codes). Standard RF readouts such as "BORESIGHT EIRP" and "CLEARANCE AS % OF F1" are kept by decision.
- **Follow-ups:** `building-tile-recovery.mjs` fails because a failed building tile is requested once more after backoff (7 against 6, also on live 1.17.0). The receiver card's three-fix limit hides separation advice when power, channel and polarization fixes exist; decide whether separation should be shown. (The other stale e2e scripts were updated on 10 Dec.)
