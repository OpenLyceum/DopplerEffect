# Implementation Notes - Doppler Effect

Developer-facing notes on the architecture. The physics is documented for educators in
[model.md](./model.md).

## Architecture Overview

Doppler Effect is a single-screen SceneryStack sim with a modular model and a layered view. Physics
runs in model space (metres, seconds); the view applies a fixed `ModelViewTransform2` (origin at layout
center, inverted y).

```
src/DopplerEffectConstants.ts   PHYSICS, SCALE, WAVE, WAVEFORM, MOVEMENT_BOUNDS, TRAIL
src/DopplerEffectColors.ts      source green, observer purple (avoid redshift/blueshift confusion)
src/preferences/
  ├─ DopplerEffectPreferencesModel.ts    microphoneEnabledProperty, singleKeyShortcutsEnabledProperty
  ├─ DopplerEffectPreferencesNode.ts     Preferences → Simulation controls
  └─ dopplerEffectQueryParameters.ts     ?microphoneEnabled (default false), ?singleKeyShortcuts (default true)

src/doppler-effect/DopplerEffectScreen.ts
src/doppler-effect/model/
  ├─ DopplerEffectModel.ts     coordinator: step, reset, Scenario / SCENARIO_CONFIGS, time reversal
  ├─ MovableObject.ts          position, velocity, moving flag, trail history
  ├─ Wave.ts                   Wavefront data type
  ├─ WaveGenerator.ts          emit fronts, expand radius, detect microphone crossing
  ├─ DopplerCalculator.ts      f_obs, findObservedSignal (pure physics helpers)
  └─ WaveformManager.ts        emitted/observed samples on a fixed time grid → graph data

src/doppler-effect/view/
  ├─ DopplerEffectScreenView.ts   layers: wave, object, graph, control
  ├─ DopplerEffectHotkeyData.ts, DopplerEffectKeyboardHelpContent.ts, DopplerEffectScreenSummaryContent.ts
  ├─ managers/
  │   ├─ WaveManager.ts           draws expanding circles from model.waves
  │   ├─ DragHandlerManager.ts    pointer drag source/observer/mic
  │   └─ KeyboardHandlerManager.ts  arrows, scenario hotkeys 0–6
  ├─ components/
  │   ├─ MoveableObjectView.ts, MicrophoneNode.ts, GraphDisplayNode.ts
  │   ├─ ControlPanelNode.ts, GridNode.ts, VectorDisplay.ts, …
  │   └─ TrailPath.ts             motion trails (age + count limits)
  └─ utils/Sound.ts               Web Audio playback from observed frequency
```

Data flows Model → View through AXON `Property` objects and `model.waves` (`ObservableArray`). User
drags update `MovableObject` position Properties on the model.

## Key design decisions

- **Specialized components.** `DopplerEffectModel` coordinates but delegates emission
  (`WaveGenerator`), shift (`DopplerCalculator`), and waveforms (`WaveformManager`). Keeps unit-tested
  pieces isolated.
- **Emission clock.** `WaveGenerator` advances `lastWaveTime` by whole 1/f₀ intervals (no per-frame
  drift) and stores each front in `waveHistory` for time reversal. `reset()` restarts the clock at the
  current time (a scenario change mid-run must not emit every interval since t = 0), and the history is
  pruned to waves a restorable time can still need.
- **Microphone crossing.** Detection uses front **sweep** only (previous radius < distance ≤ current radius)
  so fast fronts are not missed between frames and each front clicks exactly once (no static tolerance band).
- **Scenario presets.** `Scenario` enumeration + `SCENARIO_CONFIGS` set initial velocities and moving
  flags without full reset; keyboard 0–6 loads scenarios.
- **Time reversal.** The step-backward button (negative Δt) restores the nearest earlier kinematic snapshot,
  truncates later states / trail points / waves, and rewinds the emission clock (`WaveGenerator.rewindTo`);
  waves are not duplicated in `SimulationState` snapshots.
- **Movement bounds.** `MovableObject` clamps to the model's `movementBoundsProperty` (the view feeds the
  visible area, inset 200 m) and stops on contact, so objects can't drift out of view.
- **Waveform sampling.** `WaveformManager.record` takes samples every `WAVEFORM.SAMPLE_INTERVAL` of
  model time, interpolating the phase across each step, so the graphs' time axis is uniform whatever the
  frame rate or time speed (slow motion just scrolls slower). Phases come from `WaveGenerator`
  (`getEmittedPhase`, `getNextFront`) and `DopplerCalculator.findObservedSignal`. Step back pops samples
  (`rewindTo`); history is pruned with the state history.

## Model / view design

- `step(dt)` applies `modelDt = dt · SCALE.TIME · timeSpeed`, updates positions, generates/ages waves,
  runs Doppler + waveform update, sets `waveDetectedProperty` for the mic.
- `WaveManager` reads `waves` ObservableArray; no physics in the view.
- `Sound.ts` plays the synthesized microphone click (tambo `SoundGenerator`, muted by the sim sound toggle); `src/main.ts` enables `audioOptions: { supportsSound: true }` so sound controls also appear in the Preferences → Audio tab.
- **Preferences & keyboard help.** Preferences → Simulation exposes `microphoneEnabled` (default `false`) and `singleKeyShortcuts` (default `true`, WCAG 2.1.4). `DopplerEffectKeyboardHelpContent.ts` renders the `DopplerEffectHotkeyData`-driven sections alongside `SliderControlsKeyboardHelpSection`, `TimeControlsKeyboardHelpSection` (documenting `TimeControlNode`'s global Alt+K play/pause alongside Space), `ComboBoxKeyboardHelpSection`, and `BasicActionsKeyboardHelpSection`.
- Colors documented in `DopplerEffectColors.ts` to avoid conflating UI colours with shift terminology.

## Disposal conventions

The model, the screen view, and every node in it (drag listeners, `DerivedProperty`s, the microphone and graph nodes) are created once and live as long as the sim. Their links connect objects that are never torn down, so nothing is unlinked and no class has a `dispose()`. Wavefront circles are the exception that comes and goes: `WaveManager` removes them from the layer, which is enough because their color Property is only linked while they are displayed; `tests/memory-leak.test.ts` checks that removed ones are collected. Trails have their shapes replaced rather than being recreated. The one thing attached outside the scene graph, the window `keydown` listener in `KeyboardHandlerManager`, is removed by `detachKeyboardHandlers()`. Expand `tests/memory-leak.test.ts` if adding dynamic layers or scenario rebuild paths.

## Testing

Requires Node 26 (`engines.node` / `devEngines.runtime`). `npm test` (vitest, `--expose-gc`):

- `tests/DopplerCalculator.test.ts` — Doppler formula and arrival-time logic
- `tests/DopplerEffectModel.test.ts` — scenario switching, mic once-per-front, bounds, subsonic clamp, history, step-back
- `tests/WaveGenerator.test.ts` — emission cadence, aging, crossing detection
- `tests/WaveformManager.test.ts` — fixed-grid waveform sampling, phase interpolation, rewind/pruning
- `tests/memory-leak.test.ts` — WeakRef/GC regression for `DopplerCalculator`, `DopplerEffectModel` (with and without preferences, plus wave release on `reset()`), and `WaveManager` removed wave nodes

Additional suites: `npm run check:architecture`, `npm run check:unused`, `npm run test:soak` (`tests/soak/headless.soak.ts`, `tests/soak/browser.spec.ts`), and `npm run test:fuzz` / `npm run test:fuzz:quick` (`tests/fuzz/fuzz.spec.ts`).

## Multi-screen simulations

Single-screen sim. To split source-motion and observer-motion labs, follow [SceneryStackTemplate `doc/multi-screen.md`](https://github.com/OpenLyceum/SceneryStackTemplate/blob/main/doc/multi-screen.md).
