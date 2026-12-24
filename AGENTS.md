# AGENTS.md — Doppler Effect

Sim-specific context for AI assistants. General SceneryStack guidance: [OpenLyceum/.github/AGENTS.md](https://github.com/OpenLyceum/.github/blob/main/AGENTS.md).

## Project

Interactive classical **Doppler effect** simulation for sound in a uniform medium. Drag source and observer, visualize expanding circular wavefronts, live frequency shift, waveform displays, and optional microphone listening.

Physics for educators: `doc/model.md`. Architecture: `doc/implementation-notes.md`.

## Key files

| Area | Location |
|---|---|
| Screen | `src/doppler-effect/DopplerEffectScreen.ts` |
| Model | `model/DopplerEffectModel.ts`, `DopplerCalculator.ts`, `MovableObject.ts`, `WaveGenerator.ts`, `WaveformManager.ts`, `DopplerEffectConstants.ts` |
| View | `view/DopplerEffectScreenView.ts`, `WaveManager.ts`, `MoveableObjectView.ts`, `GraphDisplayNode.ts`, `MicrophoneNode.ts`, `DopplerEffectScreenSummaryContent.ts` |
| Input | `DragHandlerManager.ts`, `KeyboardHandlerManager.ts` |
| Colors / strings | `DopplerEffectColors.ts`, `DopplerEffectNamespace.ts`, `src/i18n/StringManager.ts` |

## Model

`DopplerEffectModel` drives source and observer `MovableObject`s, emits circular wavefronts via `WaveGenerator`, and computes observed frequency through `DopplerCalculator`.

| Property | Type | Meaning |
|---|---|---|
| `sourceProperty` / `observerProperty` | `MovableObject` | position, velocity, frequency |
| `scenarioProperty` | `EnumerationProperty<Scenario>` | preset configurations (Free Play, approaching, …) |
| `soundSpeedProperty` | `NumberProperty` | medium speed *c* |
| `playProperty` | `BooleanProperty` | play/pause |
| `timeSpeedProperty` | `EnumerationProperty<TimeSpeed>` | NORMAL / SLOW |
| `movementBoundsProperty` | `Property<Bounds2>` | region source/observer may move in (view keeps it = visible area less the controls) |
| `dopplerShiftProperty` | `TReadOnlyProperty<"higher" \| "lower" \| "none" \| null>` | shift of the arriving sound against the frequency *it* left at; null before any arrives |
| `wavesDetectedEmitter` | `Emitter<[number]>` | fronts that passed the microphone in a step |
| `waves` | `ObservableArray<Wave>` | expanding wavefronts |
| `waveMaxRadiusProperty` | `TReadOnlyProperty<number>` | radius fronts are retired at (m), from the movement bounds |
| `observedFrequencyRange` | `Range` | every reachable observed frequency (Hz), sizes the readout |

Trail / grid / value visibility are view-only Properties on `DopplerEffectScreenView`.

### Stepping & numerics

- Observed frequency: `f' = f · (c − vₒ) / (cₑ − vₛ)` where `vₒ` and `vₛ` are velocity components **along the line of sight**, *c* is the current speed of sound and *cₑ* the speed when the front was emitted.
- Each wavefront expands from the source position **at emission**; radius grows at `c`. Wave restoration on time-scrub uses `WaveGenerator`'s own history (not snapshotted in `SimulationState`), pruned to what the 1000-step state history can still restore.
- **Step backward** (the only reverse path; `TimeSpeed` has no negative rate) restores the nearest *earlier* snapshot and truncates everything after it (states, trails, wave history, emission clock), so replaying forward is a single timeline.
- Sources/observers stop at `movementBoundsProperty`; velocities are clamped to `0.9·c` when *c* is lowered. That clamp only covers new fronts: each `Wave` stores `soundSpeedAtEmission`, and `DopplerCalculator` divides by `c_emission − vₛ` (the wavelength of the train in flight), so fronts emitted before a drop in *c* never give a negative or unbounded readout.
- Keyboard presets `0`–`6` load scenario configurations; the key of the scenario already loaded restarts it (`model.restartScenario()`), as does the restart button beside the scenario combo box. Setting `scenarioProperty` to its current value does not notify, so this is the only way to replay a preset.
- Fronts are retired at `waveMaxRadiusProperty`: the diagonal of `movementBoundsProperty` plus `WAVE.RETIREMENT_MARGIN` on every side, never less than `WAVE.MAX_RADIUS`. Wide windows therefore keep fronts long enough to reach the far edge; `WaveManager` fades fronts to 0 at the same radius.

### Keyboard

All shortcuts live in `DopplerEffectHotkeyData` (one window `keydown` listener in `KeyboardHandlerManager`; the help dialog rows come from the same data). Ctrl/Cmd/Alt combos are ignored. A focused control keeps only the keys it uses (`isKeyOwnedByTarget`); X stops the selected object and H opens the standard Keyboard Shortcuts dialog. A focused source/observer's own keyboard drag sets the same persistent `PHYSICS.KEYBOARD_SPEED` velocity as the global arrow keys.

## Accessibility

Follows the shared [OpenLyceum accessibility convention](https://github.com/OpenLyceum/Baton/blob/main/ACCESSIBILITY.md).
`DopplerEffectScreenView` registers `DopplerEffectScreenSummaryContent` (live current-details: emitted/observed
frequency + play state) via the `screenSummaryContent` super-option, and orders the PDOM through
`pdomPlayAreaNode` (objects, observed-sound sentence) and `pdomControlAreaNode` (controls). A11y strings live under the top-level `a11y` key in each locale JSON, via
`StringManager.getA11yStrings().sim`.

## Compliance carve-outs

None. This sim follows the template, the compliance audit and the skill probes without approved deviations.

## Design decisions

Deliberate departures from fleet conventions, kept here to explain them. No Baton check reads this section; exemptions a check needs stay under Compliance carve-outs.

- **Domain clock:** `timeSpeedProperty` plus the simulation-state history (for the step-backward button) drive the clock instead of composing fleet-standard `TimeModel`.

## Testing

| Path | Purpose |
|---|---|
| `vitest.config.ts` | Fleet template: `happy-dom`, `setupFiles: ["./tests/setup.ts"]`, `execArgv: ["--expose-gc"]` |
| `tests/**/*.test.ts` | Model/physics unit tests |
| `tests/memory-leak.test.ts` | WeakRef + `forceGC` dispose regression (fleet pattern) |

Actual specs:

- `tests/DopplerCalculator.test.ts`
- `tests/DopplerEffectModel.test.ts` — scenario/emission, mic detection, bounds, history, step-back regressions
- `tests/WaveGenerator.test.ts`
- `tests/WaveformManager.test.ts`
- `tests/DopplerEffectColors.test.ts`
- `tests/browser/input-and-layout.spec.ts` (`npm run test:browser`; not run by `npm test`)
- `tests/memory-leak.test.ts`

Run `npm test`. CI runs the suite when a `test` script is present.

## Development notes

- Microphone node listens at an arbitrary point (can differ from observer icon). The Preferences → Simulation microphone toggle sets the live microphone state (and its Reset All default). Projector mode via Preferences → Visual.
