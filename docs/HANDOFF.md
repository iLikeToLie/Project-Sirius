# Handoff — Friis RF calculator / Link workspace

Last updated 11 December 2026. Everything needed to continue this work on another machine is in this repo, except the items under "Not in git".

## Where things stand

| Item | State |
|---|---|
| Repository | `github.com/iLikeToLie/Project-Sirius` (renamed from `friis-rf-calculator`; GitHub forwards the old repo URL). |
| Live site | **https://iliketolie.github.io/Project-Sirius/**. Web **1.9.0** went live on 3 November (PR #9), with fixes in PRs #10–#11 (recorded as 1.9.1). Web **1.10.0** (building heights, PR #12) and UI fixes (PR #13) are merged to `main` and live (Pages run #23 succeeded on 9 November). Web **1.11.0** (polish) is merged to `main` via PR #14 and live. Web **1.12.0** (directional antennas, PR #15 and #17) and **1.13.0** (antenna templates and performance, PR #18) are merged to `main` and live (Pages run for PR #18 succeeded on 23 November). Web **1.14.0** (single-link Calculator, PR #19) is merged and live (30 November). Web **1.15.0** (Calculator redesign, PR #20) is merged and live (checked 2 December). Web **1.15.1** (UAT bug fixes) was pushed directly to `main` (`ae7eefe`) and is live. Web **1.16.0** and **1.17.0** (PR #21, `8ef6cb5`) are merged and live. Web **1.17.1** (PR #22, merge `81b0646`) is merged and live: the Pages run succeeded on 10 December and the live bundle reports 1.17.1. |
| Branch to work from | **`main`** (web 1.17.1). `claude/epic-franklin-vhndjg` was merged in PR #22 and fast-forwarded to `main` (`81b0646`). Web 1.18.0 (backlog item 13) is committed on `claude/epic-franklin-vhndjg` and open as PR #23, not yet merged. |
| Tests | 631 unit tests across 44 files on `main` (1.17.1, `npx vitest run`, 10 December; the 614 recorded for 1.17.0 on 2 December was wrong). Earlier: 475 unit tests across 38 files (`corepack pnpm exec vitest run --dir src`, 23 November; `pnpm` is not on PATH on this machine, use `corepack pnpm`). Browser scripts twelve-sensors, drive-map, directional-antennas, link-budget-drawer, channel-rejection, noise-floor and polarization pass; measurements in `docs/diagnostics/perf-2026-11-23.md`. |

### Web 1.18.0 (11 December 2026)

- Backlog item 13 is built. Calculator mode is remembered per device and defaults to Standalone. Calculator, sweeps and placements use the standalone inputs or live workspace pair according to that mode.
- Schema 11 seeds standalone settings from older scenario files while retaining their linked values. Standalone has its own EIRP limit. Linked mode uses the workspace limit.
- Pull captures a named, timestamped snapshot of the active pair once path data is available. It preserves boresight gains, includes attenuation once in editable Other loss, and switches off manual channel derivation in the snapshot. It copies receiver noise settings and protection margin.
- Push previews the active pair's sensor changes. It writes frequency overrides to both sensors and skips directional gain. If a library omni owns a changed gain, the preview includes switching that sensor to the built-in Omni so the library model keeps its gain. The optional separation edit holds Tx fixed and moves Rx along its bearing.
- 638 unit tests in 45 files and the production build passed at commit `6959e0e`. Codex implemented it; Claude ran the browser checks against the local preview: `drive-map`, `link-budget-drawer`, `workspace-layout`, `terrain-workspace` and `multi-link-receivers` print PASS, and a smoke run of Standalone → Pull → Push showed the snapshot label and the confirmation dialog with no page errors. `drive-map.mjs` and `link-budget-drawer.mjs` now select Linked to workspace explicitly.
- Polish (11 December): in Standalone, the link graphic is headed "Standalone link view" instead of "Live link view". Push leaves an endpoint on the shared frequency if the standalone frequency already matches it. After an unedited Pull, Push now shows "No changes to apply" instead of two Shared 5.8 GHz → 5.8 GHz overrides. 639 unit tests pass and the production build passes. A browser run of Standalone → Pull → Push confirmed both fixes with no page errors. `drive-map` and `link-budget-drawer` still pass.
- PR #23 review fixes (11 December): Pull now requires complete path data, so a failed building or terrain request blocks it instead of freezing an incomplete loss budget. A snapshot records its pair and frequency; pushing it back unedited to the same pair leaves each endpoint's frequency alone, so a 2.4/2.5 GHz split survives. Move Rx along the bearing waits for terrain along the search path before calling a separation unreachable. 641 unit tests and the production build pass.
- Follow-up review fixes (11 December): the terrain request for Move Rx now covers the same stretch the solver scans, using the solver's bearing (west when Tx and Rx share a position) and stopping at the 100 km world bound. A separation that is not a finite positive number is rejected before any request. 643 unit tests and the production build pass.

### Recent work (10 December 2026)

**Working method (user decision, 10 Dec).** Use Codex (via the `codex:codex-rescue` forwarder, sonnet) for implementation and investigation to save Opus tokens. Opus writes short task prompts, reviews diffs briefly and runs the checks Codex cannot (Chromium does not start in Codex's sandbox, so browser scripts run on the Claude side).

**UAT of live 1.17.0.** Seven simulated users ran the live site: the five from 1.15.0 plus a keyboard-only user and a compliance reviewer. Codex (via the `codex:codex-rescue` forwarder) wrote each user's Playwright script and judged the results. Claude ran the scripts, because Chromium cannot start inside Codex's sandbox. Running Codex with `--sandbox danger-full-access` was blocked by auto mode.

After script fixes, 80 of 81 steps passed and 65 recomputed numbers matched. There are nine confirmed bugs (four moderate, five low): one is fixed on this branch (UAT-08), and the other eight are open in `docs/BACKLOG.md` item 14. The most important open one, UAT-09, is a "Possible fixes" power suggestion that ignores the EIRP limit. The two open reports from 1.15.0 (sector wedge not seen; edit lost on quick close) did not reproduce. Reports: `docs/uat-2026-12-10/`.

**Wording pass (humanizer).** The user asked for the in-app text to be cleaned up with the humanizer skill (blader/humanizer v4.0.0, read from GitHub; the plugin was not installed). Two commits on `claude/epic-franklin-vhndjg` (`bad2815`, `a974b38`) do the following:
- rewrite the sentences that the UAT users flagged: objective notes, interference matrix caption, Link settings note, mask Offset help, confirm prompts, Solve EIRP warnings, power-range minimum, Tilt toward target and the EIRP glossary entry;
- correct the Guide's account of how Solve applies the EIRP limit;
- lead the Guide with what the app does, and split its two longest items.

**Web 1.17.1 (commit `57892d3`; merged in PR #22).** The user approved fixing label groups 1 and 2 and keeping group 3 (standard RF terms such as BORESIGHT EIRP and CLEARANCE AS % OF F1). It contains:
- UAT-09: "Possible fixes" now caps the power suggestion at the EIRP limit when the limit is on (`mitigations()` takes the limit; the Link workspace card and matrix pass it);
- UAT-02: the status badge reads "Waiting for data" while terrain or building data loads, not "Invalid input";
- clearance codes shown as words ("Clear line of sight" and so on) in the sensor card and drawer;
- "Set to max" shows its value; "Pol. loss" and "Obstr. loss" spelled out; "Simple (ACR)" is now "Single ACR value".

Checks: 612 tests in 43 files, `tsc -b` and `vite build` pass, and a browser check of the local preview showed the new text. The two e2e scripts whose "Set to max" selectors changed (`interference-avoidance.mjs`, `interference-workspace.mjs`) still fail for older reasons: the first compares against a stale local `main`, and the second times out on a "Link" tab and fails the same way against live 1.17.0. Both scripts need updating.

**UAT fixes added to 1.17.1 (commits `5a9ef50` to `0273ea2`).** On the user's request, Codex (via `codex:codex-rescue`) fixed the six remaining UAT bugs. Claude reviewed the diff, browser-checked each fix against the local preview, and widened the map-fit label margin after the check showed one label still 2 px under the drawer:
- UAT-05 tabs pattern; UAT-06 focus after delete; UAT-04 "Check placement at map centre" readout; UAT-07 dashed gain curves and full preview; UAT-01 wrapping phone scenario names; UAT-03 map fit measures the drawer, cards and labels.
- 620 unit tests in 43 files; `tsc -b` and `vite build` pass.
- Browser scripts: 12 of 18 were failing on both live 1.17.0 and the branch, mostly because import now asks to replace the scenario and Playwright dismissed the dialog. They are updated, and 17 of 18 now pass. `building-tile-recovery.mjs` then exposed a real quirk (a failed building tile was requested again by a later load); Codex fixed it in `useBuildingTiles.ts` and added a Retry button to the missing-buildings notice. All 18 scripts pass.
- Observation for the user: the receiver card shows only the first three fixes (power, channel, polarization), so separation advice is not visible when those three exist.

**PR #22 review fixes and merge (10 Dec).** The user's review of PR #22 raised one P2 and two P3 findings. Codex (via `codex:codex-rescue`) fixed them in `6bec083`; Claude re-ran the unit tests (631 in 44 files pass) and replied on each GitHub thread. Codex reported the production build passing; Claude did not re-run it.
- P2: Fit all sensors falls back to reduced padding when the open panels are wider than the map, instead of doing nothing. The import auto-fit is only marked done after a fit succeeds, so it retries when panels close.
- P3: the badges, received-power summary and elevation callout share one pending state; the callout no longer points to the Link workspace while path data loads, and unavailable data has its own message.
- P3: avoidance wording in the Calculator and Link budget drawer now says received power should stay below the interference threshold minus the protection margin.
- The user merged PR #22 (`81b0646`); the Pages deploy succeeded and the live bundle reports 1.17.1.
- Hub `steer` and `notes` checked at session end: none pending.

### Earlier work (2 December 2026)

**Web 1.17.0: workflow, beginners and mobile (merged, PR #21, live).** This release was built on `claude/web-1.17.0`. It followed the same process: Opus planned it and Codex gpt-6.2-sol (medium) implemented five gated tasks.

One review decision: T5 hid the Terrain Range overlay until a matching result arrived, which would blank it during every drag. Opus restored the reprojection, because it is deliberate and transient. Codex's worker recovery and Retry stay.

Browser check on a local build:
- all 8 markers of the event scenario are in view after an import;
- Tilt toward target gives 3.4° for a 60 m sector aimed at a lower receiver;
- the phone sticky bar is 105 px, with no horizontal overflow;
- the Placements columns are sticky;
- the sweep lines are distinct.

614 unit tests pass.

**Web 1.16.0: consistent answers.** Opus planned it (`PATCH_1.16.0` in the session scratchpad; it is summarised here) and Codex gpt-6.2-sol (medium) implemented four tasks, each gated by tests and `tsc -b`. Opus reviewed each diff. The main changes:
- **Calculator objective:** a linked Calculator now uses the drawer's rule for objective and verdict (`linkedObjective` and `linkedStatus` in `activeLink.ts`). The toggle writes through to the receiver: Avoidance sets its objective; Desired on an interferer adds that Tx to its desired set.
- **EIRP limit:** it stays in `calculator.eirpLimit*` (schema 10) but now caps `transmitterPowerRange`, Solve and Placement Recommended.
- **Placement C/I:** Placement served receivers use `servedPowerRequirement`, which is shared with the power range.

Browser check on a local build:
- The avoidance broadcast receiver from the UAT event scenario shows Interference avoidance and its strongest interferer (Float Repeater, first in the drawer list).
- A 30 dBm EIRP limit caps MBS Repeater at 26.5 dBm.

582 unit tests pass.

1.17.0 items remain in `docs/BACKLOG.md` item 12. Fitting the map on load and import matters most; after an import, the sensors can be off-screen.

**User acceptance test of live 1.15.0, and web 1.15.1.** Five simulated users drove the live site with Playwright: a co-site planner, a campus point-to-point engineer, an event radio officer, a spectrum analyst and a first-time phone user. Codex then reviewed each report and recomputed the numbers. There were no calculation errors. Three bugs were confirmed in source:
- Untouched number fields re-committed their 2-decimal display. Tabbing through Latitude moved a sensor by about 370 m.
- Avoidance receivers showed the nearest Tx, not the strongest interferer.
- Reset under-warned, and sensor delete had no confirmation.

The fix plan was cross-reviewed by Codex against the source. Codex also implemented 1.15.1 in three tested commits; see `VERSION_HISTORY.txt`. 554 unit tests pass across 42 files.

The 1.16.0 and 1.17.0 follow-ups are in `docs/BACKLOG.md` item 12. The most important is that the map Placement layer does not check served-link C/I.

Decisions:
- Delete gets a confirmation now; Undo can come later.
- Keep `preservePrecision` rather than adding a decimals prop.
- The EIRP limit will become scenario-wide using the existing Calculator fields.

### Earlier work (30 November 2026)

**Calculator redesign, web 1.15.0 (on `claude/epic-franklin-vhndjg`, not merged).** The user found the 1.14.0 Link details panel looked detached from the rest of the Calculator. A concept with three directions is at https://claude.ai/artifact/Nr1zJqmJn4Sq3L6jHjQ6Sr. Decisions (user, 30 Nov): **direction B**; the Analysis panel **remembers its last tab** on this device (`usePref` key `calculator-analysis-tab`); the rail tiles drop Wavelength (now the FSPL note) and Received power in mW (now in the Power & noise tab); on phones the tabs are a **scrolling strip**. `DESIGN.md` no longer refers to the earlier CME Tracker idea. Plan and constraints: `docs/superpowers/plans/2026-11-30-calculator-redesign.md`. Opus planned and reviewed, and Codex ran three batches:
- shared `Tabs`, `ReadoutTile` and `Toggle`, plus a themed path-profile chart (this also restyles the drawer);
- Receiver, Channel and polarization, and Limits moved into Model inputs (`CalculatorInputs.tsx`);
- a sticky results rail with both verdicts and six tiles, and `CalculatorAnalysisPanel.tsx` (renamed from `LinkDetails.tsx`) with Budget, Solve, Clearance, Sensitivity and Power & noise tabs.

The review fixed a sticky-rail overlap (the Analysis panel now sits outside the Calculator grid), the type scale and the phone sensitivity table. 523 unit tests pass (2 new); `tsc -b` and `vite build` pass. Chromium at 1440 px and 390 px: no page-level horizontal scroll, no console errors, and arrow keys move between tabs. Possible follow-up: direction C (the schematic drawn as the waterfall).


On `claude/epic-franklin-vhndjg`, Calculator pattern loss now uses the active pair's real antenna elevations, matching Link workspace pair evaluation and the Link budget drawer. Model-owned gain fields are read-only and name the antenna model. Other loss shows the editable manual value and a separate map-derived amount, both included in the budget. The elevation callout covers missing interior terrain samples as well as endpoints.

Backlog item 10 is implemented on the branch. Batch A adds protection margin and the Marginal interference verdict, a named loss breakdown, copyable budget text, thermal noise and SNR, and EIRP and power readouts. Batch B adds solve-for range, Tx power and gain, a budget waterfall, Fresnel clearance and path profiles, and per-input headroom sensitivity. Batch C adds optional manual channel rejection and polarization loss, with read-only settings for active map pairs. Scenario settings use schema 10 with defaults for older files. Checked in Chromium at 1440 px and 390 px (30 Nov): no page-level horizontal scroll and no console errors; the Link details panel spans the full Calculator width in two columns on wide screens. PR #19 review (30 Nov) confirmed clipboard copy in Chromium at both widths; the app has a dark theme only, so there is no light-theme check.

PR #19 review fixes make linked separation recalculate the full budget along the current bearing, retain manual channel and polarization losses in both sweeps, use the enabled Rx channel bandwidth for manual noise estimates, share each linked receiver's stored noise figure with the workspace, and preserve small powers in copied budgets. The Calculator now flags provisional received power, gates power and gain Apply on active-path readiness, and offers Retry after building or terrain tile fetches are exhausted. Scenario schema remains 10.

- PR #19 follow-up verifies tile coverage before applying a solved range, reports the terrain coverage limit, and includes rooftop heights when placing Tx at the requested slant range.

### Release history (newest first)

| Version | PR | What it added |
|---|---|---|
| 1.17.1 | #22 | Second UAT fixes: fix suggestions respect the EIRP limit, Waiting for data while path data loads, clearance in words, plainer help text and Guide, tabs pattern and focus after delete, Placement readout, dashed sweep curves, phone name wrapping, map fit that measures panels and falls back when they crowd the map, building tile Retry. |
| 1.17.0 | #21 | Map fit on load and import, Tilt toward target and map-card downtilt, Guide glossary, sticky phone navigation, phone Placements table, sweep reference lines, coverage worker recovery and Solve loading status. |
| 1.16.0 | (direct to main) | Consistent answers: Calculator objective and verdict follow the workspace role (toggle edits the receiver), plain-language result summary, scenario-wide EIRP limit capping power range, Solve and Placement, Placement served-link C/I, shared-loss chip, practical mitigations, fuller copied budget. |
| 1.15.1 | (direct to main) | UAT bug fixes: untouched number fields keep stored values (coordinates, frequency, azimuth, distance) and coordinates show full precision; avoidance receivers show their strongest interferer; Reset, Import and sensor delete confirm; "No feasible power" and a pattern-loss warning on the power range. |
| 1.15.0 | #20 | Calculator redesign: Model inputs, sticky results rail with both verdicts, tabbed Analysis panel. |
| 1.14.0 | #19 | Single-link Calculator (backlog item 10): elevation-correct pattern loss, read-only model gain, manual vs derived Other loss; Link details panel with protection margin, loss breakdown, copy budget, noise/SNR, EIRP, solve-for, waterfall, Fresnel/profile, sensitivity, channel and polarization inputs. Schema 10. |
| 1.13.0 | #18 | Custom antenna point tables (schema 9), JSON and MSI files, 23 illustrative templates in four families with a hover polar preview, and a performance pass: chart library and Antennas tab load on first use (Calculator initial JS 497,976 to 280,851 bytes), debounced save flushed on page hide, drag re-evaluates only moved pairs, tile updates and map rotation once per frame. Merged 23 November. |
| 1.12.0 | #15, #17 | Directional antennas: Antennas tab with a model library (up to 24 models; built-in Omni uses each sensor's gain; sector models own their gain, with horizontal and vertical beamwidths and front-to-back) and a polar plot; per-sensor model, azimuth, downtilt and Aim at with tracking; 3GPP TR 36.814 combined pattern loss on every Tx-Rx pair (both ends), the coverage map, free-space zones, and the Interference and Placement layers; beam wedge and drag/keyboard rotate on the map; "Rotate antenna" fix suggestion; drawer "Antenna pattern loss" metric; schema 8 (migrates, all sensors start on Omni). `src/lib/rf.ts` unchanged. |
| 1.11.0 | #14 | Polish (hub decision D1): responsive nav with accessible names, compact phone header, favicon; toolbar More menu; readable sensor list that keeps the selection in view; legend tabs, Channel fieldset and card heights fixed; collision-aware marker labels; drawer chevron, metric tiles and Rx power meter (backlog item 5); Interference layer protected-limit equality safe; field key ignores names/selection/thresholds; zone grid memoised; elevation retry; frame-paced drawer resize; Guide text current. |
| 1.10.0 | #12, #13 | Building heights block paths and coverage under terrain diffraction: Buildings switch (off by default), per-sensor roof or street mount, footprint layer, buildings in the path profile; tiles from Overture Maps and the NUS HDB model; schema 7. PR #13 fixed the link-budget bar, full screen button and sensor list/legend overlap. |
| 1.9.1 | #10, #11 | Stuck zone-image layer fix, band outlines on all layers, map speed-ups, Fit all sensors on narrow maps. Docs-only version entry; package.json not bumped. |
| 1.9.0 | #9 | Twelve sensors, aggregate interference and protection margin, desired-link C/I, power limits and fixes, Tx × Rx matrix, frequency/bandwidth and polarization isolation, noise-floor helper, total Interference and transmitter Placement layers; schema 6. Whole-branch review complete; live 3 November. |
| fix | #6 | No false "Elevation tiles unavailable" notice when panning past Singapore: tiles outside the DEM are not requested, and a 404 is missing data, not an outage. |
| 1.8.0 | #5 | Distance labels on desired links; Map select (OneMap / Plain terrain); view preferences remembered per device (`usePref`); F toggles full screen; Link settings number fields readable and frequency scale labels at their log positions; sensor list stops above the legend; vendor chunks (MapLibre, charts, React); deploy workflow on current action majors (Node 24) and `ubuntu-24.04`. |
| 1.7.1 | #4 | Full screen button; resizable Link budget drawer (drag handle, keys, Expand); pan margin widened from 0.05° to 0.3°. |
| 1.7.0 | #3 | Consolidation: multi-transmitter receivers (`desiredTxIds`, schema 5, stacked Rx meters, drawer link pin), terrain coverage style toggle (Gradient / Bands), free-space rings hidden in terrain mode. |
| 1.6.0 | #1, #2 | Terrain diffraction (ITU-R P.526 Bullington) on AW3D30, radial coverage map, objectives, compact cards, Link budget drawer; then the CloudRF-style coverage gradient and terrain model for migrated scenarios. |
| 1.5.0 | — | Singapore map workspace: OneMap Grey basemap, up to 6 TX/RX sensors, free-space range zones, schema 3. |
| 1.4.0 | — | Plan-view Link workspace with synthetic terrain; superseded by 1.5.0. |

`VERSION_HISTORY.txt` has the full release notes for every version.

## Branches

- `main`: released baseline; contains web 1.17.1 (PR #22).
- `claude/epic-franklin-vhndjg`: web 1.17.1, merged (PR #22); fast-forwarded to `main`.
- `claude/practical-turing-nywbaj`: web 1.12.0 (directional antennas), merged (PR #15). Kept for reference.
- `feature/antenna-templates-perf`: web 1.13.0 (templates, hover preview, performance pass), merged (PR #18). Also merged: `feature/antenna-patterns-ui` (#17), `fix/building-tile-recovery` (#16).
- Merged and kept for reference: `feature/v2-ui` (#1), `worktree-coverage-aesthetic` (#2), `integrate/consolidation` (#3), `feature/workspace-layout` (#4), `feature/suggestions` (#5), `fix/elevation-offline` (#6), `feature/multi-link-receivers` (via #3), `feature/interference-avoidance` (#9), `feature/ui-tweaks-bands-outline` (#10), `feature/map-performance` (#11), `claude/dreamy-bell-a3obkr` (#12), `feature/ui-fixes` (#13), `fix/e2e-stale-scripts`, `claude/hub-housekeeping-app-polish-vxhtc8` (#14).
- `feature/link-workspace-terrain` (`609b284`): **do not merge.** Despite being a late commit, most of its files are older copies of v2-ui or multi-link files, and it lacks the drawer and PR #2. Its one new change (hide rings in terrain mode) and its docs were ported by hand into #3.
- Merged branches can be deleted on GitHub once you no longer need them (the user chose to delete `feature/link-workspace-terrain` and the merged ones, decision D5; not yet done).
- `.claude/` (including local worktrees) is git-ignored; re-create worktrees with `git worktree add` if needed.

## Read in this order

1. This file, then `docs/BACKLOG.md` (open ideas, with done items marked).
   For directional antennas (web 1.12.0, merged), read `docs/superpowers/specs/2026-11-16-directional-antennas-design.md` (sections 9 and 10 supersede earlier sections; section 11 records what was built) and `docs/superpowers/plans/2026-11-16-directional-antennas.md`.
   For building heights (web 1.10.0, merged in PR #12), read `docs/superpowers/specs/2026-11-08-building-heights-design.md`; its section 7 records what was built.
   For interference avoidance, read `docs/superpowers/plans/2026-11-02-interference-avoidance.md` and `docs/INTERFERENCE_AVOIDANCE_REVIEW.md` next.
2. `REPOSITORY_BRIEF.md`: the original repo review (pre-1.4.0 baseline and the calculation rules to preserve). Its URLs predate the rename.
3. `docs/superpowers/specs/2026-10-26-link-workspace-v2-design.md`: the approved v2 design (terrain, coverage, drawer).
4. `docs/superpowers/plans/2026-10-27-multi-link-receivers.md` and `docs/MULTI_LINK_REVIEW.md`: the multi-transmitter plan and its verification record.
5. `docs/superpowers/plans/2026-10-26-link-workspace-v2.md` and `docs/superpowers/specs/2026-10-26-singapore-map-workspace-design.md`: executed plans and earlier design, for reference.
6. `design-exploration/`: early research and prototype.

`CODEX_BRIEF.md` is historical (the multi-link and v2 Codex briefs).

## Code map (where things live)

- `src/lib/rf.ts`: Version 3 Friis engine. **Do not change**; terrain loss is added through `otherLossDb`.
- `src/lib/propagation.ts`, `coverage.ts`: Bullington diffraction and the radial coverage sweep (run in `src/workers/fieldWorker.ts`).
- `src/lib/interference.ts`: receiver assessments, aggregate/worst-single powers, protected limits, desired-link C/I, transmitter power allowances, fix suggestions and placement classification.
- `src/lib/isolation.ts`: rectangular channel overlap, ACR/stepped-mask rejection, polarization mismatch and receiver noise floor. Pair-specific losses enter `pairLinkInputs` in `sensors.ts`.
- `src/lib/multiField.ts`: independent per-source power rasters for free-space and terrain paths, dispatched through `fieldWorker.ts` and `useMultiField.ts`.
- `src/lib/interferenceLayer.ts`: receiver/source selection, field combination and categorical rendering for Interference and Placement layers.
- `src/lib/sensors.ts`: pair evaluation, `resolveDesiredTxs`, `receiverSummary`, `worstLink`, `meterScale`.
- `src/lib/antenna.ts`: antenna models and per-sensor pointing: the 3GPP TR 36.814 pattern (`patternLossDb`, `pairPatternLoss`), `resolveAntenna` and `effectiveGainDbi` (the only readers of antennas), aim tracking, and model validation.
- `src/components/AntennasTab.tsx` and `AntennaPolar.tsx`: the Antennas tab (model library, model editor, sensor pointing table) and its polar plot.
- `src/lib/activeLink.ts`: the active pair the Calculator, sweeps and drawer show, with the optional `LinkPin`.
- `src/lib/state.ts`: load, validation and migration through schema 11. New fields default when absent; saved key in `localStorage` is unchanged.
- `src/lib/signalColour.ts`: gradient colours and ranges.
- `src/components/map/MapWorkspace.tsx`: workspace state (prefs, full screen, drawer size, coverage style, basemap) and wiring.
- `src/components/map/SensorMap.tsx`: MapLibre map, zones, rings, link lines, distance labels, basemap visibility, `PAD` pan margin.
- `src/components/map/LinkBudgetDrawer.tsx`: drawer, resize handle (`DrawerSize`), link pin, `RxMeterStack`, `PathProfileChart`.
- `src/components/map/useElevationTiles.ts`: DEM tile cache; `DEM_BOUNDS` limits requests to the bundled tiles.
- `src/components/usePref.ts`: per-device view preferences (`friis-rf:pref:*` keys), safe when storage is blocked.
- `.github/workflows/deploy-pages.yml`: test, build with `VITE_BASE=/<repo name>/`, deploy on push to `main`.

## Decisions the user made (do not re-ask)

- **Sensors:** transmitters and receivers, up to **12** in web 1.9.0, each with a TX/RX toggle.
- **Objective:** a receiver has a set of **desired transmitters**, **Auto (nearest)** by default (1.7.0). The objective is a **workspace default plus per-receiver override**. An avoidance receiver shows the displayed pair against the interference threshold.
- **Coverage style:** terrain coverage can be drawn as a **gradient or as bands**, with a toggle (1.7.0).
- **Consolidation:** build on `main`; keep every feature; prefer the latest work, but not stale file copies.
- **Workspace room (1.7.1):** the map must allow centring a setup near the coast; full screen mode; a resizable or full-size Link budget drawer.
- **Releases:** the user reviews on the live site, so changes go out as PRs merged to `main` (which deploys). Ask before merging unless told to merge.
- **Shared settings:** sensors default to the shared operating frequency; web 1.9.0 permits per-sensor overrides and bandwidths.
- **Interference (2 Nov):** default aggregation applies to avoidance receivers only; default protection margin is 3 dB with receiver overrides. Desired links require 10 dB C/I by default. Both receiver rejection models retain values when toggled; XPD is a fixed adjustable input (15 dB default).
- **Directional antennas (16 Nov, hub D10 and chat):** the antenna library lives in its own Antennas tab. The model owns the gain; pointing (azimuth, downtilt, Aim at) is per sensor, on the map card and in the tab. The vertical pattern and downtilt are included, with a "Rotate antenna" fix suggestion, aim tracking and drag to rotate on the map.
- **Calculator calculation and version:** the Version 3 workbook default calculation in `src/lib/rf.ts` is preserved. The Calculator uses single-link statuses and reads the app version from `package.json` for its version chips and Guide.
- **Map:** a terrain map of **Singapore**, not satellite, using MapLibre + OneMap Grey (Plain terrain is an option). Layout **B**: full-bleed map with floating cards, desktop-first.
- **Zones:** range zones use the **linked receiver's** settings.
- **Terrain:** terrain should **block links** (frequency-dependent), with a **radial coverage map** like `Reference Images/`.
- **Buildings (1.10.0):** class-default heights where none is known (drawn fainter), per-sensor mount (roof by default), Buildings off by default (decisions D6–D8, 8 Nov). Data from Overture Maps and the NUS HDB model.
- **Elevation source:** **ALOS AW3D30 v4** tiles `N001E103` and `N001E104`. Publishing the derived tiles is fine (`public/dem/` is committed).
- **Calculator scope (30 Nov, reverses the earlier merge plan):** the Calculator stays and is being improved, but remains a single Tx -> single Rx tool; multi-Tx/multi-Rx work (aggregation, matrices, placement layers, desired-transmitter sets) stays in the Link workspace.
- **Floating cards** must be smaller. The **link objective** and the **frequency-scaled transmit animation** must be retained.

## Calls made by the assistant (user may revisit)

**1.4.0 / 1.5.0**
- Flat ground by default in 1.4.0; the Calculator keeps its own objective toggle; migrated sensors keep their Calculator names.
- The interference zone is a red tint with an outline, not a hatch. Auto names (T#/R#) follow a role change. New sensors step outward from the map centre.
- The map chunk is lazy-loaded; zone image updates are queued.
- 1.4.0 scenarios with negative total elevation are lifted so every height above ground is ≥ 0.

**v2 (1.6.0)**
- The coverage map follows the zone receiver's effective objective, with a "Show all bands" toggle.
- The drawer shows the shared Other loss as typed; diffraction is listed separately and included in total losses. Edits write back through `applyInputEdit`.
- All map scenarios, new and migrated, use the `terrain` model (migrated 1.4.0 scenarios keep terrain elevation off).

**1.7.0 – 1.8.0**
- Schema 5: a saved `intendedTxId` becomes a one-item `desiredTxIds` list; unknown or duplicate ids are dropped; an empty list returns to Auto.
- Gradient is the default coverage style; bands are the pre-gradient look with outlines.
- Pan margin 0.3° (about 33 km) beyond Singapore.
- Drawer resize: minimum 120 px, arrow keys 40 px, Page keys 160 px, Home = minimum, End = Expand; desktop only (≥ 1001 px).
- View preferences live in `localStorage` per device, not in scenario files. Full-screen state is not remembered.
- Distance labels are HTML markers 14 px above the link midpoint (no glyph server for map text). They stay visible when panels are hidden.
- Plain terrain hides the OneMap layer; its attribution stays.
- Version numbers: 1.7.0 consolidation, 1.7.1 layout, 1.8.0 suggestions.

## Calls made by the assistant (directional antennas, 16 Nov)

- The coverage map assumes the receiver is aimed at the Tx (no Rx pattern loss). Interference and Placement layers use both real azimuths.
- Downtilt is per sensor.
- Calculator gain edits for a sensor on a library model are refused; the model owns the gain.
- Aim at is disabled for Omni sensors in the Antennas tab.
- The polar plot shows the model without tilt.

## Calls made by the assistant (templates and performance, 23 Nov)
- All four template families were chosen by the user (omni, narrow sectors, directional extras, dishes); the preview is the plot only, and the performance pass is quick wins only (user choices).
- Presets are copied in as ordinary models, so there is no schema change. Omni-family presets use the custom kind so the vertical shape is kept. The preset file holds 23 of the 24 library slots, so at most one more preset fits; the loader fails loudly if the limit would drop one.
- The menu gained arrow-key, Home, End and Escape handling so previews work from the keyboard (not asked for).
- Debounced save: 400 ms, flushed on page hide, hidden tab and unmount. Browser scripts read the scenario through `scripts/e2e/fixtures/saved-scenario.mjs`, which flushes first.
- Measured effect on the 12-sensor drag is small (worker posts 382 to 376, action 4.78 s to 4.28 s); the earlier map-performance pass had already taken the big wins. The main gain is the smaller initial bundle. Out of scope and still open: tile decode and grid sampling on the main thread, a shared worker pool.

## Known minor issues (deferred)

- Selecting a receiver can draw zones with another linked receiver's settings (the card names it).
- The zone fill can be up to half a grid cell off its outline.
- A typed separation over unloaded tiles drifts sub-metre after load; very large values can leave Singapore.
- Below 1001 px the cards stack under the map. With seven or more sensors clustered tightly, marker and distance labels can still overlap.
- Fixed in 1.11.0 (branch): elevation tiles now retry after network errors; the zone ground grid is memoised; the drawer no longer covers the sensor list; favicon added; nav buttons keep labels at every width.

## Open items

- **Calculator:** web 1.14.0 (backlog item 10) is merged to `main` (PR #19, 30 November) and deployed.

- **Old URL redirect:** create a public repo `iLikeToLie/friis-rf-calculator` with a redirect page to `/Project-Sirius/` (keep path and hash) and enable Pages. **First** run `git remote set-url origin https://github.com/iLikeToLie/Project-Sirius.git` in every clone, because creating that repo ends GitHub's forwarding of the old repo URL. This step was blocked by a permission prompt and is not done.
- **Backlog:** item 1 (label-free street basemap, Protomaps or a OneMap style) is open; item 5 (drawer Rx meter) is done in 1.11.0. Item 8 (directional antennas) is done and merged (web 1.12.0). See `docs/BACKLOG.md`.
- **Coverage cost:** with the vertical pattern, a 720-radial terrain sweep over 15 km takes about 49 ms omni, 68 ms with one Sector end and 89 ms with both (measured 16 Nov, in the worker).
- **OneMap API terms:** confirm tile use from a public site (registration may be required).
- **Buildings:** join data.gov.sg HDB Property Information (`max_floor_lvl`) for post-2019 blocks (the host is blocked in cloud sessions; run `scripts/buildings/build_buildings.py` locally); multi-edge diffraction; a light-theme check of the footprint layer.
- **Final review (1.9.0):** Task 16 completed all eleven Review Focus cases and independent code review. Three Important findings were reproduced and fixed; the two Minor findings (protected-limit equality colour and unnecessary field recomputation) are fixed in 1.11.0 on the branch. In the twelve-sensor terrain fixture, p95 input-to-frame delay was 7.1 ms and worker requests peaked at 374.7 ms. See `docs/INTERFERENCE_AVOIDANCE_REVIEW.md` for measurement limits and screenshots.

## Not in git (copy manually or re-create)

| What | Why not in git | How to restore |
|---|---|---|
| `Map/N001E103.zip`, `Map/N001E104.zip` (AW3D30 v4, ~8.7 MB) | The original JAXA data is not redistributed | Only needed to rebuild `public/dem/`. Copy from the old machine, or download from JAXA (https://www.eorc.jaxa.jp/ALOS/en/aw3d30/, free registration) into `Map/` |
| `Reference Images/*.png`, `design-exploration/uisp-reference.png` | Third-party screenshots | Copy manually; described in the v2 and 1.5.0 specs |
| `.superpowers/`, `.claude/` | Scratch and local worktrees | Not needed |

## Environment setup on a new machine

- **Clone:** `git clone https://github.com/iLikeToLie/Project-Sirius.git` (use the new name so the remote survives the redirect repo above).
- **Node and pnpm:** Node ≥ 22 (tested on 24.22.1; CI uses 24). `corepack pnpm install`, then `corepack pnpm test` (302 passing at Task 16), `corepack pnpm build`, `corepack pnpm dev`.
- **Dev and preview server:** locally the base path is `/friis-rf-calculator/` (CI sets `VITE_BASE` from the repo name). For browser checks: `corepack pnpm build`, then `node_modules/.bin/vite preview --host 127.0.0.1 --port 5199 --strictPort`.
- **GitHub CLI:** `gh auth login` (account `iLikeToLie`). On Windows, if `gh` is not on PATH, use `"C:/Program Files/GitHub CLI/gh.exe"`.
- **Git identity:** per repo: `git config user.name iLikeToLie` and `git config user.email 113039795+iLikeToLie@users.noreply.github.com`.
- **Browser checks** (`playwright-core`, not a project dependency):
  - Install it in a scratch folder: `npm i playwright-core@1.49.1`.
  - Set `PLAYWRIGHT_MODULE` to that package's `index.mjs` (on Windows as a `file:///C:/...` URL) and `CHROMIUM_EXECUTABLE` to Chrome (for example `C:/Program Files/Google/Chrome/Application/chrome.exe`).
  - With the preview on port 5199, run: `scripts/e2e/workspace-layout.mjs`, `terrain-workspace.mjs`, `link-budget-drawer.mjs`, `multi-link-receivers.mjs`. All four print `PASS`.
  - `drive-map.mjs` and `nudge-check.mjs` are older drivers that stub OneMap and elevation.
- **Claude Code plugins** used in these sessions (user-level, so reinstall them):
  ```
  claude plugin marketplace add obra/superpowers-marketplace && claude plugin install superpowers@superpowers-marketplace
  claude plugin marketplace add mksglu/context-mode && claude plugin install context-mode@context-mode
  claude plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill && claude plugin install ui-ux-pro-max@ui-ux-pro-max-skill
  git clone --depth 1 https://github.com/Nutlope/hallmark && cp -R hallmark/skills/hallmark ~/.claude/skills/hallmark
  ```

## How to resume

1. Check out `feature/interference-avoidance` (or enter its existing worktree) and run the setup above; confirm 302 tests pass.
2. Read the completed plan and review record. To reproduce Task 16, run `scripts/e2e/interference-avoidance.mjs` against production preview with the browser environment variables above; screenshots and timing are written under `.superpowers/review-task16/` by default.
3. Keep the branch local until the user authorizes publishing or integration. A merge to `main` deploys to Pages.
4. Web 1.9.0 versioning is in `package.json` and `VERSION_HISTORY.txt`; the plan explicitly excludes `src/App.tsx` edits, including its historical version labels and guide.

## NotebookLM reference notebook (6 November 2026)
User approved uploads of this handoff, BACKLOG.md, the 2 November interference-avoidance plan and INTERFERENCE_AVOIDANCE_REVIEW.md. All four processed successfully in notebook 85e439be-cfd6-4073-b247-fce820d1e5a8 (Project Sirius � Link Budget Workbench). Cited summary completed in conversation 020f161c-55c8-412f-9a9c-04bddcb7b3b1 after an initial command returned no usable answer. Generated synthesis is advisory; repository documents remain authoritative and uploaded sources are snapshots. No code changes, merge or deployment. Hub database synchronization unavailable through connected tools.

