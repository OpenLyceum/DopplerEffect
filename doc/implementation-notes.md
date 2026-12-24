# Doppler Effect — Implementation Notes

Notes for maintainers. The physics is documented for educators in [model.md](./model.md).

## Architecture

One screen, a coordinator model that delegates to small physics helpers, and a layered view.
Physics runs in model space (metres, seconds); the view applies a fixed `ModelViewTransform2`
(0.1 px/m, origin at the layout centre, y inverted).

```
src/DopplerEffectConstants.ts   PHYSICS, SCALE, WAVE, WAVEFORM, MOVEMENT_BOUNDS, FREQUENCY_*, TRAIL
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
  ├─ createObservedStatusStringProperty.ts   sentence saying what the observer hears (PDOM, responses)
  ├─ managers/
  │   ├─ WaveManager.ts           draws expanding circles from model.waves
  │   ├─ DragHandlerManager.ts    pointer and keyboard drag of the source and observer
  │   └─ KeyboardHandlerManager.ts  arrows, scenario hotkeys 0–6
  ├─ components/
  │   ├─ MoveableObjectView.ts, MicrophoneNode.ts, GraphDisplayNode.ts
  │   ├─ ControlPanelNode.ts, GridNode.ts, VectorDisplay.ts, ScaleMarkNode.ts, …
  │   └─ TrailPath.ts             motion trails (last 5 s)
  └─ utils/Sound.ts               microphone click (tambo SoundGenerator)
```

Data flows Model → View through AXON `Property` objects and `model.waves` (`ObservableArray`). User
drags set the `MovableObject` velocity Properties on the model (see below); only the microphone's drag
writes a position.

## Key design decisions

- **Specialized components.** `DopplerEffectModel` coordinates but delegates emission
  (`WaveGenerator`), shift (`DopplerCalculator`), and waveforms (`WaveformManager`). Keeps unit-tested
  pieces isolated.
- **Domain clock instead of the template `TimeModel`.** `timeSpeedProperty` (Normal 1, Slow 0.25)
  and the 1000-entry `SimulationState` history that backs Step back drive time directly; the
  template's `TimeModel` has no rewind. AGENTS.md records this as a design decision.
- **Radius from cumulative travel.** `WaveGenerator` keeps `travelDistance` = ∫ c dt and each front's
  `birthTravel`; radius is their difference. Lowering *c* therefore slows every front in flight, and
  a rewind restores exact radii from `travelHistory` even if *c* changed meanwhile. Do not go back to
  per-front `r += c·dt`, which breaks the rewind.
- **Emission clock.** `WaveGenerator` advances `lastWaveTime` by whole 1/f₀ intervals (no per-frame
  drift) and stores each front in `waveHistory` for time reversal. `reset()` restarts the clock at the
  current time (a scenario change mid-run must not emit every interval since t = 0), and the history is
  pruned to waves a restorable time can still need.
- **Microphone crossing.** Detection uses front **sweep** only (previous radius < distance ≤ current
  radius), so fast fronts are not missed between frames and each front counts exactly once (a static
  tolerance band made a front click on two consecutive frames). `wavesDetectedEmitter` emits the number of
  fronts that crossed in the step. Don't go back to a boolean Property: it stays true while fronts pass on
  consecutive frames, and clicks are lost.
- **Doppler shift.** `dopplerShiftProperty` compares the observed frequency with the arriving front's own
  `sourceFrequency` (never with `emittedFrequencyProperty`), within `FREQUENCY_READOUT.SHIFT_TOLERANCE`.
  It is null until a front arrives, which is also how the view knows to show no observed value.
- **Subsonic by construction.** `soundSpeedProperty` is clamped to 171.5–686 m/s, and lowering it
  rescales any velocity above 0.9·c. Fronts already in flight keep the c they were emitted at
  (`Wave.soundSpeedAtEmission`), and the Doppler denominator uses it, so c_e − v_s,∥ ≥ 0.1·c_e never approaches zero and fronts
  never overtake one another (which `findObservedSignal` relies on).
- **Dragging sets velocity.** `DragHandlerManager` maps the pointer's offset from the object to a
  velocity (`POSITION_TO_VELOCITY_FACTOR`), so a drag is motion with a Doppler shift rather than a
  teleport. The view calls its `step()` every frame, so a pointer held still is caught up with, not passed.
  Pointer coordinates are global and go through `globalToParentPoint` first, so the speed does not depend on
  the window size. The velocity persists on release by design; X, or a click on the object, stops it. Keyboard drag of a focused object sets the same `KEYBOARD_SPEED` as the global arrows.
- **Scenario presets.** `Scenario` enumeration + `SCENARIO_CONFIGS` (speeds from
  `PHYSICS.SCENARIO_SPEED`) reset positions, waves and graphs and set the velocities and moving flags,
  without a full reset; keyboard 0–6 loads scenarios. `scenarioProperty` does not notify when set to its
  current value, so `restartScenario()` replays one: the current scenario's key and the `RestartButton`
  beside the combo box call it.
- **Time reversal.** The step-backward button (negative Δt) restores the nearest earlier kinematic snapshot,
  truncates later states / trail points / waves, and rewinds the emission clock (`WaveGenerator.rewindTo`);
  waves are not duplicated in `SimulationState` snapshots.
- **Movement bounds.** `MovableObject` clamps to the model's `movementBoundsProperty` and stops on contact.
  The view's `layoutControls` feeds it the visible area, less the control panel and combo box row, inset
  200 m, so objects can't drift out of view or behind the controls. Shrinking the bounds moves resting
  objects and the microphone back inside.
- **Layout.** `layoutControls` runs when the visible bounds change and when the combo box or control panel
  changes size, as they do on a runtime language switch.
- **Trails** are recorded as far back as the state history can rewind; `getTrailPoints` returns the last
  `TRAIL.MAX_AGE` seconds.
- **Waveform sampling.** `WaveformManager.record` takes samples every `WAVEFORM.SAMPLE_INTERVAL` of
  model time, interpolating the phase across each step, so the graphs' time axis is uniform whatever the
  frame rate or time speed (slow motion just scrolls slower). Phases come from `WaveGenerator`
  (`getEmittedPhase`, `getNextFront`) and `DopplerCalculator.findObservedSignal`. Step back pops samples
  (`rewindTo`); history is pruned with the state history.

## Model / view connection

- `step(dt)` applies `modelDt = dt · SCALE.TIME · timeSpeed`, moves the objects, expands and emits
  fronts, updates the observed signal and the waveform buffers, stores a `SimulationState`, and emits
  `wavesDetectedEmitter` for the microphone.
- `WaveManager` mirrors `model.waves` (an `ObservableArray`) into circle nodes that fade to 0 at
  `model.waveMaxRadiusProperty` (the radius `WaveGenerator` retires them at);
  no physics in the view.
- `Sound.ts` plays the microphone click as a tambo `SoundGenerator`, muted by the sim's sound
  toggle; `main.ts` sets `supportsSound: true` so the Audio preferences tab appears.
- Source green and observer purple (`DopplerEffectColors.ts`) avoid red/blue, which students would
  read as red/blueshift.

## Query parameters and preferences

| Parameter | Default | Preference |
|---|---|---|
| `microphoneEnabled` | `false` | Simulation → microphone (also its Reset All default) |
| `singleKeyShortcuts` | `true` | Simulation → single-key shortcuts (WCAG 2.1.4) |

## Disposal

The model, the screen view, and every node in it (drag listeners, `DerivedProperty`s, the microphone and graph nodes) are created once and live as long as the sim. Their links connect objects that are never torn down, so nothing is unlinked and no class has a `dispose()`. Wavefront circles are the exception that comes and goes: `WaveManager` removes them from the layer, which is enough because their color Property is only linked while they are displayed; `tests/memory-leak.test.ts` checks that removed ones are collected. Trails have their shapes replaced rather than being recreated. The one thing attached outside the scene graph, the window `keydown` listener in `KeyboardHandlerManager`, is removed by `detachKeyboardHandlers()`. Expand `tests/memory-leak.test.ts` if adding dynamic layers or scenario rebuild paths.

## Accessibility

All shortcuts live in `DopplerEffectHotkeyData`: S / O select the source / observer; arrows (and
A, D, W) give the selected object a steady velocity and X stops it; + / − change the frequency by 0.1 Hz; , / .
change c by 1 m/s; 0–6 load scenarios; T trails, M microphone, Space play/pause, R reset, H opens
the standard Keyboard Shortcuts dialog.
One window `keydown` listener in `KeyboardHandlerManager` handles them, ignoring Ctrl/Cmd/Alt
combos, and the help dialog rows come from the same data. Turning off the single-key preference
disables all of these shortcuts. A focused control keeps only the keys it uses (`isKeyOwnedByTarget`): the test
is what the element does, not its `tabIndex`, because SceneryStack focuses the title heading at startup.
Only + / − and , / . repeat while held. Focusing an object selects it. `DopplerEffectScreenSummaryContent` gives live emitted and
observed frequency and play state. The draggable objects and a live sentence about the observed sound are
ordered under `pdomPlayAreaNode`, and the controls under `pdomControlAreaNode`.

## Testing

- `tests/DopplerCalculator.test.ts` — the Doppler formula and the retarded-phase interpolation of
  `findObservedSignal`.
- `tests/DopplerEffectModel.test.ts` — scenario switching, one microphone click per front, bounds,
  subsonic clamp, state history and step-back regressions.
- `tests/WaveGenerator.test.ts` — emission cadence, phase continuity across frequency changes,
  crossing detection.
- `tests/WaveformManager.test.ts` — fixed-grid sampling, phase interpolation, rewind and pruning.
- `tests/DopplerEffectColors.test.ts` — contrast of the objects, rings and traces in both profiles.
- `tests/browser/input-and-layout.spec.ts` — `npm run test:browser`: keyboard input, drags at two window
  sizes, layout after a language switch, and the accessibility DOM.
- `tests/memory-leak.test.ts` — collection of `DopplerCalculator`, `DopplerEffectModel` (with and
  without preferences, and waves released on `reset()`), and wave nodes removed by `WaveManager`.
