# Doppler Effect — Model

This document describes the physics behind the single-screen simulation for educators. Developers
should read [implementation-notes.md](./implementation-notes.md).

## Overview

The simulation demonstrates the **classical Doppler effect** for sound in a uniform medium. A **source**
emits periodic circular **wavefronts** that expand at speed *c*; when the source or an **observer**
(microphone) moves, the spacing of wavefronts along the line of sight changes and the **observed
frequency** shifts. Students drag the source and observer, pick preset scenarios, enable a
microphone at an arbitrary point, and watch wavefronts, frequency readouts, and waveforms update in
real time.

The key ideas a student should take away:

- Motion **toward** the observer compresses wavefront spacing → **higher** observed pitch; motion
  **apart** stretches spacing → **lower** pitch.
- The shift depends on the velocity components **along the line of sight**, not total speed alone
  (perpendicular motion gives no first-order shift).
- Each emitted wavefront expands from the source position **at emission**; the geometric bunching of
  circles is the visual origin of the effect.
- The formula below is **non-relativistic** and assumes a stationary uniform medium.

## Quantities and units

Model space uses **metres** and **seconds**; the view draws 0.1 px per metre, so the play area is
kilometres wide and a 4 Hz tone has a wavelength of about 86 m. The source starts 1000 m left of
centre and the observer 1000 m right; both can be dragged anywhere in the visible area.

| Quantity | Symbol | Units | Notes |
|---|---|---|---|
| Sound speed | c | m/s | Uniform medium (default 343 m/s; range 171.5 – 686 m/s) |
| Source position / velocity | **x**_s, **v**_s | m, m/s | Green source icon; speed clamped to 0.9·c |
| Observer position / velocity | **x**_o, **v**_o | m, m/s | Purple observer icon; speed clamped to 0.9·c |
| Microphone position | **x**_m | m | Optional listening point near the centre (can differ from observer) |
| Emitted frequency | f₀ | Hz | Tone at the source (default 4 Hz; range 0.8 – 8 Hz) |
| Observed frequency | f | Hz | At observer from Doppler formula |
| Simulation time | t | s | Advances when play is on; Slow runs at 0.25× |
| Wave radius | r | m | Distance front has traveled since emission |
| Phase at emission | φ | rad | 2πn for the n-th front since reset: every front is a crest |

## Doppler shift

**Classical Doppler shift** along the unit vector **d**̂ from the wave origin (at emission) to the
observer:

```
f = f₀ · (c − v_o,∥) / (c_e − v_s,∥)
```

Here c is the current speed of sound and c_e the speed when the front left the source. They are
equal unless *c* is changed while fronts are in flight. The denominator sets the wavelength
λ = (c_e − v_s,∥)/f₀ of the train already emitted; the numerator is how fast the observer meets
it now. So with nothing moving, changing *c* briefly shifts the heard frequency (to f₀·c/c_e) until
the fronts emitted before the change have passed.

where v_s,∥ = **v**_s · **d**̂ and v_o,∥ = **v**_o · **d**̂ (positive when motion is **along** **d**̂
in the direction from source toward observer). This matches the implementation in `DopplerCalculator`
(with the sim's sign convention for approach/recede scenarios).

## Scenarios

Keys 0–6 (or the scenario menu) put the source and observer back at their starting positions, clear
the waves, and set these velocities. Pressing the current scenario's key again, or the restart button
beside the menu, starts it over:

| # | Scenario | Source velocity | Observer velocity |
|---|---|---|---|
| 0 | Free play | 0 | 0 |
| 1 | Source approaching | +100 m/s (x) | 0 |
| 2 | Source receding | −100 m/s (x) | 0 |
| 3 | Observer approaching | 0 | −100 m/s (x) |
| 4 | Observer receding | 0 | +100 m/s (x) |
| 5 | Same direction | +100 m/s (x) | +100 m/s (x) |
| 6 | Perpendicular | +100 m/s (y) | 0 |

The perpendicular scenario starts the source 1000 m below its usual place, so it crosses the horizontal
line through the observer. Sound emitted during the crossing (heard about 6 s later) has no first-order shift; sound
emitted before it is shifted up and sound emitted after it is shifted down.

"Approaching" and "receding" assume the default layout (source on the left). With c = 343 m/s the
source-approaching case gives f = 4 × 343/243 ≈ 5.65 Hz, and the observer-approaching case
f = 4 × 443/343 ≈ 5.17 Hz: equal speeds, unequal shifts. Arrow keys give the selected object a
steady 100 m/s until X stops it. While the pointer is down, dragging sets a velocity proportional to how
far the pointer leads the object, so the object slows as it catches up with a pointer held still. On release
it keeps the velocity it has then; clicking an object (no lead) stops it.

## Wave emission and observation

**Wave emission.** New fronts spawn every Δt = 1/f₀ at the **current** source position, storing
position, birth time, source velocity at emission, f₀, and phase. Changing f₀ keeps the fraction of a
cycle already elapsed, as a real oscillator would, so the source's phase never jumps. Existing fronts expand:

```
r(t) = ∫ c dt   (discrete steps: r ← r + c · Δt)
```

The integral is taken over the current speed of sound, so lowering *c* slows every front already in
flight, as it would in a real medium whose temperature changed. A front is removed once its radius
exceeds the diagonal of the play area plus a 500 m margin on every side (at least ≈ 11.7 km), so it
reaches every point of the visible area, however wide the window.

**Arrival at observer.** A front has reached the observer when r ≥ |**x**_o − **x**_emit|. The
observed-frequency readout applies the Doppler formula to the newest front that has arrived, and shows a
dash until there is one. The "blueshifted" / "redshifted" label compares that reading with the frequency at
which the *same* front left the source, not with the source's present setting, so changing f₀ alone never
shows a shift. Differences below 0.05 Hz, half the last displayed digit, are not labelled.

**Waveform graphs.** Both graphs plot cos φ against time over the last 2 s, with the present at the
right edge and a grid line every 0.5 s, so students can count cycles per grid square to compare
frequencies. The emitted trace is the source's phase, so each crest is a front leaving the source. The
observed trace is the phase at the observer, interpolated between the newest front that has passed and
the next one still on its way:

```
φ_obs = φ_k + 2π · overshoot_k / (overshoot_k + shortfall_k+1)
```

where overshoot is how far front k has gone past the observer and shortfall is how far front k+1 still
has to go. This is the source's phase at the retarded time, so each observed crest is a front passing
the observer and the trace's frequency *is* the Doppler-shifted one; the geometry accounts for source
and observer motion without applying the formula. The trace is flat until the first front arrives.

**Microphone detection.** A separate point can detect front **crossings** (the radius sweeps past
its distance during a step) and plays a click for each, independent of the observer readout. The
microphone is off by default (Preferences → Simulation, or `?microphoneEnabled=true`).

## Simplifications and assumptions

- **Non-relativistic** classical acoustics; no electromagnetic Doppler or relativistic corrections.
- **Single uniform medium** with constant *c* (no wind, temperature gradients, or attenuation with distance).
- **Point source** and **point observer**; no directivity, diffraction, or standing-room reverberation.
- **Strictly subsonic** — source and observer speeds are clamped to `0.9·c` (including when *c* is
  lowered), so the simulation does not enter the supersonic / shock-wave (Mach cone) regime.
- **Discrete time.** Positions advance with one explicit step per frame; a front emitted part-way
  through a step is placed with the radius it would have reached, so wavefront spacing does not
  depend on the frame rate.
- **Visible region.** Moving objects stop short of the window edge, the control panel and the scenario
  menu.
- **Step back** restores only the last 1000 steps; it rebuilds positions, wavefronts and graphs from
  recorded history rather than integrating backwards.
- The emitted frequency (0.8–8 Hz) is far below audible pitch so that individual fronts can be
  watched; the microphone click marks each front rather than reproducing a tone.

## References

- R. Serway & J. Jewett, *Physics for Scientists and Engineers* — Doppler effect for sound.
- Any introductory waves text: moving source vs. moving observer diagrams.
- PhET *Sound Waves* and its moving-source demonstrations (pedagogical lineage).
