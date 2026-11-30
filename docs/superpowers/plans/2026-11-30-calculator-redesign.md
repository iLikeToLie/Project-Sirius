# Calculator redesign (direction B): plan

Date: 30 November 2026. Target release: web 1.15.0. Concept and mockup: https://claude.ai/artifact/Nr1zJqmJn4Sq3L6jHjQ6Sr

## Why

The web 1.14.0 Link details panel (`src/components/calculator/LinkDetails.tsx`, `CalculatorAnalysis.tsx`, `CalculatorChannel.tsx`) uses nine native `<details>` accordions with large sentence-case readouts in CSS columns. The rest of the Calculator uses panels with an amber eyebrow and a divider, metric tiles, and form grids. The panel mixes inputs with outputs, separates the interference verdict from the headline result, and its charts use old-theme colours.

## Decisions (user, 30 November)

- D-R1: direction B. Inputs move into Model inputs, both verdicts sit in a sticky results rail, and read-only analysis becomes one tabbed Analysis panel. Direction C (the schematic drawn as a waterfall) is a possible later follow-up.
- D-R2: the Analysis panel remembers its last tab on this device (`usePref`, not part of the scenario).
- D-R3: the rail shows six tiles. Wavelength goes into the FSPL tile's note, and Received power in mW goes into the Power & noise tab.
- D-R4: on phones the tabs are a horizontally scrolling strip.
- `DESIGN.md` no longer refers to the original CME Tracker idea.

## Constraints (all batches)

- Do not change `src/lib/rf.ts`, any calculation in `src/lib/*`, the scenario schema (stays 10) or `normalizeState`. This is presentation only.
- Keep every existing prop, handler and validation message. Moving a control must not change what it commits.
- Linked map pairs keep their read-only behaviour. The protection margin, bandwidth and channel settings come from the Link workspace and show as read-only.
- Render every tab panel in the markup, with `hidden` on inactive panels, so static-render tests still see every value. Keep the existing lazy work gated on the active tab: the solve is computed only while Solve is active, and the path profile only while Clearance is active.
- Tests may change only where an assertion matches markup that moved (for example `<summary>…` or `</dt><dd>`). Each assertion must keep checking the same value.
- Styles go at the end of `src/styles.css` in the active (second) theme layer and use its tokens (`--hairline`, `--mute`, `--yellow` and so on). Do not add raw hex values in components.
- Dark theme only. The page must have no horizontal scroll at 390 px.

## Target layout

1. Live link view (unchanged).
2. Left: Model inputs, with these sections in order: Link objective, Scenario, Signal and geometry, Antenna gain and losses, **Receiver** (sensitivity, interference threshold, protection margin, Rx bandwidth, Rx noise figure), **Channel and polarization** (moved from `CalculatorChannel`; the toggle and editor for manual links, read-only fields labelled "Set in the Link workspace" for linked ones), **Limits** (Check EIRP limit toggle and EIRP limit field).
3. Right: a sticky results rail. It holds the hero (received power, pair, ActivePathNotice), two verdict rows (Objective: `result.status`; Interference: `details.secondaryVerdict`) and six tiles:
   - Link margin: dB, note "above sensitivity".
   - To protected limit: `protectedHeadroomDb`, note "<thresholdHeadroomDb> dB to raw threshold".
   - SNR: note "noise <noiseFloorDb> dBm".
   - Boresight EIRP: dBm, note in W. When the limit is enabled, show the headroom and limit status instead.
   - FSPL: note "λ <wavelength> m".
   - System losses: note "see Budget tab".

   Below the tiles: the Elevation unavailable callout when needed, and Copy link budget with its status line. The old objective-explainer callout is removed because the objective selector already explains each mode.
4. Full width: the Analysis panel. It has an eyebrow, the title "How <Pr> dBm is reached", and a tab strip: Budget, Solve, Clearance, Sensitivity, Power & noise.
   - Budget: a table where each row is a step, a bar (aria-hidden), the change and the level. The bars are HTML percentage widths on one scale, with a dashed line at the target level. Losses are red, gains green, levels blue. Zero-change rows are folded behind a "Show N zero rows" button, but stay in the markup. The pair name is shown above the table.
   - Solve: the target selector as a styled select, then three cards (range, Tx power, combined gain), each with its own Apply buttons and errors.
   - Clearance: tiles (60% rule, % of F1, F1 radius, worst point), then the path profile for linked pairs or the manual obstruction fields.
   - Sensitivity: a table with a two-sided bar per input (decrease bar to the left of a centre rule, increase to the right) and signed values.
   - Power & noise: a power table (dBm, mW, W for Tx, EIRP and Rx), thermal noise, SNR, the I/N threshold card with Apply, and EIRP headroom when the limit is enabled.

## Batches

1. **Shared pieces.** A `Tabs` component with roving tabindex, arrow keys, Home and End, `aria-controls`, and a strip that scrolls horizontally on phones. A `ReadoutTile` styled like `.metric`. A styled `Toggle` (checkbox) and select style. Chart.js path-profile font and colours switched to the app's monospace stack and current tokens (this also restyles the drawer's profile). Remove the old-theme hex values from the waterfall.
2. **Move the inputs.** Move the Receiver, Channel and polarization, and Limits sections into Model inputs. Delete their old places in LinkDetails.
3. **Results rail and Analysis tabs.** Build the rail and the Analysis panel as specified, remove `.calculator-details` columns, and persist the tab with `usePref('calculator-analysis-tab', 'budget', oneOf(...))`.
4. **Review and release (Opus).** Whole-diff review, Chromium at 1440 px and 390 px, keyboard pass, then VERSION_HISTORY, HANDOFF, BACKLOG and the hub. Release as web 1.15.0.

Verification after each batch: `corepack pnpm exec tsc -b`, `corepack pnpm exec vitest run --dir src`, `corepack pnpm exec vite build`.
