# UAT brief: live web 1.17.0 (December 2026)

Target: https://iliketolie.github.io/Project-Sirius/ (live, version 1.17.0). Source of the same build: /home/user/Project-Sirius (branch `claude/epic-franklin-vhndjg` = `main` at 8ef6cb5). Read the source (`src/App.tsx`, `src/components/**`, `src/lib/**`) to find real labels, roles and aria-labels before writing selectors. Do NOT edit the repository.

## How this run works

Codex cannot launch Chromium inside its own sandbox. So:
1. **Codex writes** one Playwright script per persona: `uat/<persona>/run.mjs`, plus `uat/<persona>/expected.md` (what the persona expects to see, with hand-computed numbers and the formula used).
2. **Claude runs** each script outside the sandbox and leaves the outputs in `uat/<persona>/out/`.
3. **Codex judges** the outputs against `expected.md` and the source, and writes `uat/<persona>/report.md`.

(`uat/` = /tmp/claude-0/-home-user-Project-Sirius/f35525e0-9b2a-5ae4-a17b-a3d201e383ec/scratchpad/uat/)

## Script rules

- ES module, `import { chromium } from 'playwright'`; `chromium.launch()` with no options. Do not run it yourself.
- Desktop personas: viewport 1440x900. Phone persona: `devices['iPhone 13']`. Screenshots at deviceScaleFactor 1.
- Use a fresh context; clear storage at start so each run begins from defaults (unless the scenario is about persistence).
- Wrap each step in a helper `step(name, fn)` that records `{name, ok, error, ms}` and keeps going after a failure (one broken selector must not end the run). Take a screenshot after each step: `out/NN-<slug>.png`.
- After each step that shows numbers, dump the visible text of the relevant panel to `out/NN-<slug>.txt` (innerText), so the judge can read the exact values.
- Collect console errors and page errors and failed requests into `out/console.json`.
- At the end, write `out/steps.json` (all step records) and exit 0 even if steps failed. Total run time under 4 minutes; per-action timeouts 15 s.
- Where the app needs a file (Import), build it in the script from the app's own export format (read the export code in the source) and write it under `out/`.
- Record wording that confused the persona: for each step, add `notes: []` to the record with any label, warning or help text the persona would find unclear, jargon-heavy, inconsistent or robotic. Quote the exact text. This list feeds a later wording cleanup.

## Personas (folder names in brackets)

1. **Co-site planner** (`cosite`): several transmitters and receivers on one rooftop/mast; checks interference avoidance, C/I, channel rejection masks, the Link budget drawer and the shared-loss chip. Verifies the strongest interferer named for an avoidance receiver.
2. **Campus point-to-point engineer** (`campus-ptp`): two directional (sector/panel) antennas across a campus; aims them, uses Tilt toward target, checks terrain/building clearance, fade margin and the Calculator in linked mode. Explicitly looks for the **sector beam wedge** on the map (an unreproduced report: "the sector beam wedge was not seen").
3. **Event radio officer** (`event`): sets up an event scenario, imports and exports a scenario file, checks that the map fits all markers after import, uses Placements to pick repeater sites, reads the result summary.
4. **Spectrum analyst** (`spectrum`): frequency sweeps (Required level line, dash styles), the interference matrix (scrolling, large scenario), noise floor, polarization loss, EIRP limit capping Solve and the power range.
5. **First-time phone user** (`phone`): iPhone-sized viewport, no RF background. Uses the Guide and glossary, sticky navigation, the Placements table on a phone, landscape header. Reports anything confusing. Also tests the **last edit lost on quick close** report: edit a value, immediately close the page (`page.close()` within 300 ms of the edit), reopen in the same context, and record whether the edit survived.
6. **Keyboard-only / accessibility user** (`a11y`, new): no mouse. Tab through the whole app, operate tabs, number fields, toggles, dialogs (Reset, Import confirm, sensor delete confirm) and the Calculator mode controls with the keyboard. Record focus order, invisible focus, keyboard traps, controls without accessible names, and colour-only status cues. Use `page.keyboard` only, plus `page.accessibility.snapshot()` or an axe-like check written inline (no new npm packages).
7. **Compliance reviewer** (`compliance`, new): checks that a scenario-wide EIRP limit is applied everywhere it should be (power range, Solve, Placement Recommended), that the copied/exported link budget states EIRP, positions and clearance, and that the numbers in the budget add up (recompute EIRP = Tx power + gain - cable loss, received level, margin). Reads the Guide's definitions and flags any that disagree with the numbers.

## Also check (all personas, where natural)

Fixes from 1.16.0 and 1.17.0 should hold: linked Calculator objective and verdict follow the workspace; map fit on load and import; 6-decimal coordinates; downtilt on the map card; sticky phone nav; phone Placements table; sweep Required level line; scrollable matrix; coverage worker Retry; Solve range loading status.

## report.md (written in phase 3)

Short. Sections: *Summary* (2-3 lines), *Bugs* (each: steps, expected, actual, evidence file, source location if found, severity), *Numbers checked* (value, recomputed, match?), *UX issues*, *Wording* (quoted text, why it reads badly, suggested plain rewrite), *Steps that could not run* (and why). Never report a bug you could not tie to evidence in `out/`.
