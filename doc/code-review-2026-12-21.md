# Code review — 2026-12-21

Local pre-release review (CRC) of `main` at `f4c3430`, using the `scenerystack-code-review` checklist. Findings 1 and 2 were reproduced with probe tests; 3, 4 and the microphone timer in 6 come from reading the code (3 and 4 now have regression tests). All findings except the performance profile were fixed in the same pass.
No GitHub issues were opened.

## Scope

- Automated gates: lint, type check, unit tests, build, architecture, Knip, compliance, template drift, and the quick browser fuzz.
- Source read: the whole model (`DopplerEffectModel`, `DopplerCalculator`, `MovableObject`, `WaveGenerator`, `WaveformManager`, `Wave`), the constants, the screen view, the input managers, `WaveManager`, `StatusTextNode`, `MicrophoneNode`, `Sound`, the screen summary, and the memory-leak suite.
- Not read line by line: `GraphDisplayNode`, `GridNode`, `ScaleMarkNode`, `TrailPath`, `VectorDisplay`, `ControlPanelNode`, the preferences files.

## Validation

Node v26.13.0 (the repo requires 26).

| Gate | Result |
|---|---|
| `npm run lint` | pass |
| `npm run check` | pass |
| `npm test` | 56 passed (50 before this review, plus 6 regressions) |
| `npm run test:soak:headless` | pass |
| `npm run build` | pass; bundle 2.68 MB (866 kB gzip) |
| `npm run check:architecture` | pass |
| `npm run check:unused` (Knip) | pass |
| `npm run test:architecture` | 54 passed |
| `check-repo-compliance.sh` | `Compliance check passed` |
| `check-template-drift.sh` | 6 version drifts (see Repo state) |
| `npm run test:fuzz:quick` | pointer and keyboard fuzz pass |
| `npm run fix` | no changes |
| Built sim, `?ea`, Playwright screenshots | no page errors; restart button, readout row and the en/fr layout checked |

## Findings

### 1. Observed frequency goes negative or unbounded when *c* is lowered with fronts in flight — **fixed**

`DopplerCalculator.calculateObservedFrequency` divided by `c_now − v_s`. Here `v_s` is the velocity stored on the front when it was emitted, and `c_now` is the current speed of sound. The sound-speed clamp in `DopplerEffectModel` only rescales the live velocities. It cannot change fronts that are already travelling.

Reproduction: source at 0.9 × 343 m/s, run 1 s, then lower *c*. The readout ranged from −138 Hz to 40 Hz at c = 300 m/s, reached −5 Hz at c = 171.5 m/s, and peaked at 113 Hz at c = 320 m/s. Sweeping the slider passes through the pole at c = v_s. The "Blueshifted/Redshifted" label flipped with the sign.

Fix:
- Each `Wave` now stores `soundSpeedAtEmission`.
- The formula is now `f' = f · (c − v_o) / (c_e − v_s)`. The denominator is the wavelength of the train already emitted, and the numerator is how fast the observer meets that train now. This is the physically correct result, and `c_e − v_s ≥ 0.1·c_e` always holds.
- Regressions, all failing against the old code:
  - `DopplerCalculator.test.ts`: a unit test of the formula.
  - `DopplerEffectModel.test.ts`: a model-level test at three lowered speeds.
  - `DopplerEffectModel.test.ts`: a stationary test that checks the readout against the observed waveform graph, which is computed independently from phase.
- **Visible change to the readout:** with nothing moving, changing *c* now shows a brief shift while the fronts already emitted pass the observer. For example, it reads 4·200/343 ≈ 2.33 Hz for up to about 10 s after dropping to 200 m/s. This is physically right, since the wavelength is fixed at emission. The observed graph already showed this shift; before the fix, the readout showed 4 Hz and disagreed with it. See finding 5 for the label this now drives.
- `AGENTS.md`, `doc/model.md` and `doc/implementation-notes.md` are updated to match.

### 2. Re-selecting the current scenario does nothing — **fixed**

`scenarioProperty` notifies only on change. After a preset ran (for example "Source approaching" until the source stopped at the bound), choosing it again from the combo box or its number key did nothing; the user had to pick another scenario first. Reproduced with a probe test.

Fix:
- `DopplerEffectModel.restartScenario()` re-applies the current scenario (positions, velocities, waves, graphs).
- The current scenario's number key now restarts it (`KeyboardHandlerManager`).
- A scenery-phet `RestartButton` beside the combo box does the same, with the same context response as a scenario change. Its accessible name is `a11y.sim.controls.restartScenario` (en/fr/es).
- The keyboard-help label and its description now say that the key restarts.
- Regression: `DopplerEffectModel.test.ts`, "restarts the current scenario…".

Left as is: the combo box keeps showing the preset's name after the user drags the objects away.

### 3. Fronts are retired at a radius fixed by the default bounds, not the visible area — **fixed**

`WAVE.MAX_RADIUS` was the diagonal of the default `MOVEMENT_BOUNDS` (about 11.7 km), but the view replaces `movementBoundsProperty` with the visible area. On a wide window, fronts were removed (and faded to 0) before they reached an observer or microphone at the far edge.

Fix:
- New `model.waveMaxRadiusProperty`: the diagonal of the movement bounds plus `WAVE.RETIREMENT_MARGIN` (500 m) on every side, which covers the microphone's wider drag area. It is never less than `WAVE.MAX_RADIUS`.
- `WaveGenerator` uses it to retire, prune and restore fronts, and `WaveManager` fades to it.
- Regression: a 16 km-wide bounds test with the microphone 15 km from the source. It fails with the old radius.

### 4. Observed-frequency readout layout — **fixed**

- The `NumberDisplay` was sized for `Range(-100, 100)`, but the largest reachable reading is now about 608 Hz. It now uses `model.observedFrequencyRange`, derived from `frequencyRange`, `soundSpeedRange` and `MAX_SPEED_FACTOR`. Regression: a test reaches more than 160 Hz and checks that the range contains it.
- The shift label was placed once in the constructor, so it overlapped the number when either grew. The readout and label are now an `HBox` in an `AlignBox`. The view centres them in the free span between the restart button and the graphs (`StatusTextNode.setHorizontalSpan`), and `maxWidth` shrinks them if they don't fit.
- Checked in the built sim with `?ea` at 1280 × 720 and 900 × 700, in English and French.

### 5. Shift label: light vocabulary, and the motion gloss can be wrong — **fixed**

The labels read "Blueshifted (approaching)" and "Redshifted (receding)". After fix 1, "receding" appeared in Free Play with nothing moving, just from lowering *c*. The motion gloss is now replaced by the acoustic meaning, which is always true:
- en: "Blueshifted (higher pitch)" / "Redshifted (lower pitch)"
- fr: "son plus aigu" / "son plus grave"
- es: "tono más agudo" / "tono más grave"

The red/blueshift vocabulary is kept as a link to the astronomy sims. Change it to plain "Higher/Lower pitch" if you prefer. The string keys are unchanged.

### 6. Minor and polish — **fixed**, except performance

- `MicrophoneNode`: one pending `stepTimer` hide is kept and cleared before each new detection, so an earlier timer no longer cuts a later ring short.
- The selection highlight uses `UI.SELECTION_HIGHLIGHT_PADDING` instead of the literal `+ 5`.
- The microphone start position is `INITIAL_POSITIONS.MICROPHONE`, and `reset()` calls `microphonePositionProperty.reset()`.
- The preset speed is `PHYSICS.SCENARIO_SPEED` instead of 8 literals.
- Reset All and the `r` hotkey share `DopplerEffectScreenView.resetAll()`.
- `doc/model.md` claimed that scenarios set velocities "without moving the objects", but `applyScenario` resets positions. Corrected.
- **Still open, performance (not measured):** each front is its own `Circle`, updated every frame, so the worst case is about 545 live circles (more on wide windows, since fronts now live longer). Profile at the maximum frequency and minimum *c* before release.

## Checks with no finding

- Physics: the Doppler sign convention, the retarded-phase interpolation in `findObservedSignal`, drift-free emission spacing, frequency changes that keep the phase continuous, and the exact radii (`∫c dt`) across speed changes and rewind all hold.
- Step backward truncates the future consistently across states, trails, wave history, emission clock and waveform samples.
- Keyboard: one `HotkeyData` source is shared with the help dialog; Ctrl/Alt/Meta and editable targets are respected; the whole map is gated by the single-key preference (WCAG 2.1.4) and by modal dialogs; values are clamped to the slider ranges.
- Keyboard speed (100 m/s) never exceeds 0.9·c_min (154 m/s), so the keyboard path cannot break the subsonic invariant.
- Sound goes through tambo `soundManager`, so it respects the global mute.
- No `Number.toFixed`, raw view colours, `Math.random`, window timers, TODOs, or leftover `Sim*` names.

## Repo state (reported, not changed)

- Local `main` is 6 commits ahead of `origin/main` (the doc refresh, CREDITS, the template-owned `index.html`, and the dependabot merge). The remote `dependabot/…74b7b7d5ac` branch is already merged locally and can go once pushed.
- Template drift is the template lagging behind Dependabot (vite 8.4.4, @swc/core 1.16.31, @playwright/test 1.66.1). Do **not** run `check-template-drift.sh --fix`: it would downgrade these packages. Bump the template instead.

## Limitations

These were not run:
- Browser query-parameter passes: `?ea&listenerOrder=random`, `?stringTest=dynamic|long|double|rtl|xss`, `?showPointerAreas`, `?deprecationWarnings`.
- A DevTools heap comparison.
- axe.
- The long fuzz (`test:fuzz:long`) and the browser soak (`test:soak:browser`).

Designer, performance and accessibility sign-offs are release gaps, tracked outside this review.
