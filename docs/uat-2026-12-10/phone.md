# Phone UAT report · Web 1.17.0

## Rerun verdicts

- **01 · Pass after settling.** The initial text shows loading and an invalid-input verdict. The settled result is −51.20 dBm and Possible interference. [Results](out/01-open-phone-calculator.txt)
- **05 · Pass.** At 844 × 390, the title and four actions are unobscured. Import, Export and Reset are icon-only with accessible names. [Screenshot](out/05-inspect-landscape-header.png), [layout log](out/steps.json)
- **06 · Pass.** Calculator opened first, then the Placements row showed 300 m after reopening. Close was called at 17.88 ms and completed at 20.71 ms. [Result](out/06-quick-close-and-reopen.txt)

## Summary

All six steps passed. Portrait navigation and landscape controls worked. The clipped pinned names and misleading loading verdict were observed. Console, page and failed-request logs were empty.

## Bugs

- **Low · Steps 03–04 and 06 · Pinned Scenario cells clip identifying text.** Expected distinct site names while comparing status across the table. At the far-right scroll position, Tower sector A and Tower sector B both appear as “Tower secto”; “Rooftop direct LOS” appears as “Rooftop dir.” The full names are present in the input labels. The default names come from [src/data/defaults.ts](/home/user/Project-Sirius/src/data/defaults.ts:7). The editable name is placed in a single-line input and constrained to the fixed-width sticky column, which narrows to 112 px on phones. [Step 04 screenshot](out/04-scroll-phone-placements-table.png), [step 04 text](out/04-scroll-phone-placements-table.txt), [src/App.tsx](/home/user/Project-Sirius/src/App.tsx:535), [src/styles.css](/home/user/Project-Sirius/src/styles.css:276), [input sizing](/home/user/Project-Sirius/src/styles.css:283), [phone width rule](/home/user/Project-Sirius/src/styles.css:342).

- **Low · Step 01 · Loading terrain is labeled Invalid input.** Expected a pending status for default valid inputs. The initial readout says “INVALID INPUT” while path data loads and resolves without an edit. [Initial and settled text](out/01-open-phone-calculator.txt). The badge renders the invalid-result status independently of the path loading message (`src/App.tsx:305–309,357`, `src/components/calculator/CalculatorAnalysis.tsx:82–88`).

## Numbers checked

| Value | Recomputed or checked against evidence | Match? |
| --- | --- | --- |
| Calculator EIRP and noise, step 01 | 30 + 12 − 1.5 = 40.50 dBm, or 10^((40.50 − 30)/10) = 11.22 W. −174 + 10 log₁₀(20,000,000) + 6 = −94.99 dBm. The displayed fade target is 15.00 dB. The schematic shows 500 m, 30.00 dBm transmit power, 12.00 dBi gain and 1.50 dB transmit cable loss. | Yes |
| Settled Calculator budget, step 01 | 30 + 12 + 15 − 101.70 − 6.50 = −51.20 dBm. Margins 33.80 dB above sensitivity, −16.80/−13.80 dB protected/raw headroom and 43.79 dB SNR match. | Yes |
| Guide glossary, step 02 | 0 and 10 dBm convert to 1 and 10 mW. 3 dBi gives 10^(3/10) ≈ 2×. EIRP 20 − 2 + 8 = 26 dBm. FSPL at 2.4 GHz over 100 m is 80.04 dB. A −95 dBm signal is 5 dB below −90 dBm sensitivity. Required level −90 + 10 = −80 dBm. Link margin −78 − (−90) = 12 dB. −85 dBm is 5 dB over the −90 dBm threshold. Protected limit −90 − 6 = −96 dBm. I/N threshold −100 − 6 = −106 dBm. C/I −75 − (−95) = 20 dB. ACR −60 − 30 = −90 dBm. XPD −70 − 20 = −90 dBm. Two −100 dBm signals add to −96.99 dBm, with the strongest single signal at −100 dBm. | All examples match |
| Rooftop direct LOS at 250 m, steps 03–05 | 95.67 dB FSPL, 3.00 dB row losses, −39.67 dBm received, +45.33 dB link margin, −25.33 dB interference margin, rank 1 and Acceptable link. | Yes |
| Rooftop direct LOS at 300 m, step 06 | 97.25 dB FSPL, 3.00 dB row losses, −41.25 dBm received, +43.75 dB link margin, −23.75 dB interference margin, rank 1 and Acceptable link. Close was called within 17.88 ms and finished within 20.71 ms, below both the 300 ms test limit and the 400 ms debounce. The 300 m value survived reopening. | Yes |
| Other nine placements, steps 03–06 | All captured inputs match the defaults. Every displayed loss, power, margin, rank and status matches the recomputation. Baseline ranks in table order are 1, 2, 3, 5, 7, 8, 4, 6, 9, 10. The edit leaves all ranks unchanged. | Yes |
| Portrait navigation and table, steps 02–04 | Glossary heading top 136.89 px versus bar bottom 105 px, a 31.89 px gap. At scroll Y 1,547 px the sticky bar top was 0 and Sections spanned 54–96 px. Table widths were 1,720 px content and 324 px visible, giving 1,396 px maximum scroll. Status ended at x=357 inside the x=358 right edge. Both header and first-row pinned cells stayed at x=33 and x=81. All 10 rows were recorded and page width was 390 px. | Yes for the recorded portrait checks |
| Landscape geometry, step 05 | 844 × 390 px, 49 px navigation and 50 px header. Actions end at or before x=830, y=91. | Yes |

Placement calculations use FSPL = 32.44 + 20 log₁₀(5,800) + 20 log₁₀(distance in km) and received power = 30 + both gains − FSPL − the five row losses. Link margin is power + 85 and interference margin is −65 − power. Under Desired communication, −70 dBm and above is acceptable and signals below −85 dBm have no link. Rank counts stronger rows plus one. [Defaults](/home/user/Project-Sirius/src/data/defaults.ts:72), [RF equations](/home/user/Project-Sirius/src/lib/rf.ts:36), [placement calculation](/home/user/Project-Sirius/src/lib/rf.ts:107), [Calculator extras](/home/user/Project-Sirius/src/lib/calculatorExtras.ts:22), [noise equation](/home/user/Project-Sirius/src/lib/isolation.ts:13), [glossary examples](/home/user/Project-Sirius/src/App.tsx:551).

The save code schedules a state write after edits and also flushes on page hide, hidden visibility or cleanup. The capture establishes persistence for this Chromium close path. The event that flushed the save was uninstrumented, and real iPhone tab close remains untested. [Step 06 text](out/06-quick-close-and-reopen.txt), [save lifecycle](/home/user/Project-Sirius/src/App.tsx:118), [debounce](/home/user/Project-Sirius/src/lib/debouncedSave.ts:1).

## UX issues

- On first paint, the Calculator schematic says “INVALID INPUT” while the results say path data is loading. This can send a first-time user looking for an entry mistake before they have touched a field. The app renders the numerical verdict directly and renders path progress separately. [Step 01 screenshot](out/01-open-phone-calculator.png), [step 01 text](out/01-open-phone-calculator.txt), [schematic badge](/home/user/Project-Sirius/src/App.tsx:357), [loading notice](/home/user/Project-Sirius/src/components/calculator/CalculatorAnalysis.tsx:82).
- Sections clips items at the edge of the portrait strip and hides the horizontal scrollbar. The partial items hint that more sections exist, but the user has to discover the sideways swipe. [Step 01 screenshot](out/01-open-phone-calculator.png), [step 03 screenshot](out/03-use-sticky-navigation-after-scrolling.png), [navigation styles](/home/user/Project-Sirius/src/styles.css:100).

## Wording

| Quoted text | Why it reads badly | Plain rewrite |
| --- | --- | --- |
| “PREDICTED RECEIVED POWER” | A negative dBm reading can look like an error without a comparison rule. | “Expected signal at the receiver” with “Higher dBm means a stronger signal. −60 dBm is stronger than −80 dBm.” |
| “The web app reproduces the Version 3 workbook's free-space link budget, distance sweep, selectable Tx/Rx gain sweep, and placement comparison.” | It assumes the reader knows the workbook, the acronyms and what a sweep does. | “Estimate signal strength, see how it changes with distance or antenna gain, and compare possible sites.” |
| “Equivalent isotropically radiated power” | Expanding the acronym leads with an unfamiliar word. | “EIRP measures how strong the transmitted signal is in a given direction, compared with an antenna that sends power equally in every direction.” |
| “Aggregate vs worst-single interference” | The labels obscure which signals are counted. | “Combined interference or strongest interfering signal” |
| “Received-power rank (1 = strongest)” | A rank looks like a site recommendation even though it sorts only by signal strength. | “Rank by signal strength (1 is strongest). Check Status to see whether the site meets your goal.” |
| “Pol. loss (dB)” | The abbreviation hides the cause of the loss. | “Loss from mismatched antenna polarization (dB)” |
| “Obstr. loss (dB)” | The abbreviation hides that the field is for obstacles. | “Signal loss from obstacles (dB)” |
| “Rooftop direct LOS” | A beginner must decode LOS, and the phone cell clips the name. | “Rooftop with a clear path” |
| “Interference margin” | The sign is easy to misread when a strong row also says Acceptable link. | “dB below the interference threshold. A negative value means the signal is above the threshold.” |
| “INVALID INPUT” | During loading it implies bad entries even though the terrain data is still arriving. | “Waiting for terrain data” while the request is pending. |
| “Path data loading - results may change” | The capture had no result, so “may change” hides what the user is waiting for. | “Loading terrain data to estimate signal strength.” |

## Steps that could not run

All six steps were verified. Physical iPhone tab closure and the particular lifecycle event that flushed the write remain untested.
