import { Bounds2, Vector2 } from "scenerystack";
import { describe, expect, it } from "vitest";
import { INITIAL_POSITIONS, PHYSICS, WAVE, WAVEFORM, type WaveformPoint } from "../src/DopplerEffectConstants.js";
import { DopplerEffectModel, Scenario } from "../src/doppler-effect/model/DopplerEffectModel.js";

const DT = 1 / 60;

function run(model: DopplerEffectModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    model.step(DT);
  }
}

/** Frequency of a graph trace, from its first and last crests (Hz). */
function traceFrequency(data: WaveformPoint[]): number {
  const crests: number[] = [];
  for (let i = 1; i < data.length - 1; i++) {
    const y = data[i]?.y ?? 0;
    if (y > 0.5 && y >= (data[i - 1]?.y ?? 0) && y > (data[i + 1]?.y ?? 0)) {
      crests.push((data[i]?.t ?? 0) * WAVEFORM.TIME_WINDOW);
    }
  }
  return (crests.length - 1) / ((crests[crests.length - 1] ?? 0) - (crests[0] ?? 0));
}

describe("DopplerEffectModel", () => {
  it("does not emit a burst of waves when the scenario changes mid-run", () => {
    const model = new DopplerEffectModel();
    run(model, 30);
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    model.step(DT);
    expect(model.waves.length).toBeLessThanOrEqual(1);
  });

  it("does not keep a stale observed frequency after switching to a stationary scenario", () => {
    const model = new DopplerEffectModel();
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    run(model, 15);
    expect(model.observedFrequencyProperty.value).toBeGreaterThan(PHYSICS.EMITTED_FREQ);
    model.scenarioProperty.value = Scenario.FREE_PLAY;
    model.step(DT);
    expect(model.observedFrequencyProperty.value).toBe(model.emittedFrequencyProperty.value);
  });

  it("clicks the microphone exactly once per wavefront wherever it sits", () => {
    // Sweep positions across one frame's front advance (c·dt ≈ 5.7 m): a static
    // tolerance band used to double-detect fronts landing just short of the mic.
    for (let offset = 0; offset < 6; offset++) {
      const model = new DopplerEffectModel();
      model.microphoneEnabledProperty.value = true;
      model.microphonePositionProperty.value = new Vector2(-500 + offset, 0);
      let detections = 0;
      for (let i = 0; i < 8 * 60; i++) {
        model.step(DT);
        if (model.waveDetectedProperty.value) {
          detections++;
        }
      }
      // Fronts emitted early enough to reach the mic (500 m - offset away) within 8 s
      expect(detections).toBe(Math.floor((8 - (500 - offset) / PHYSICS.SOUND_SPEED) * PHYSICS.EMITTED_FREQ));
    }
  });

  it("stops moving objects at the movement bounds", () => {
    const model = new DopplerEffectModel();
    model.movementBoundsProperty.value = new Bounds2(-2000, -1000, 2000, 1000);
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    run(model, 60);
    expect(model.sourcePositionProperty.value.x).toBeCloseTo(2000);
    expect(model.sourceMovingProperty.value).toBe(false);
  });

  it("keeps objects subsonic when the sound speed is lowered", () => {
    const model = new DopplerEffectModel();
    model.sourceVelocityProperty.value = new Vector2(300, 0);
    model.soundSpeedProperty.value = model.soundSpeedRange.min;
    expect(model.sourceVelocityProperty.value.magnitude).toBeCloseTo(
      model.soundSpeedRange.min * PHYSICS.MAX_SPEED_FACTOR,
    );
  });

  it("keeps the observed frequency positive and bounded when the sound speed is lowered mid-flight", () => {
    // Fronts emitted near 0.9·c must not divide by (c_now − v_s) once c drops below v_s.
    for (const loweredSpeed of [PHYSICS.SOUND_SPEED * 0.5, 300, 320]) {
      const model = new DopplerEffectModel();
      model.sourceVelocityProperty.value = new Vector2(PHYSICS.SOUND_SPEED * PHYSICS.MAX_SPEED_FACTOR, 0);
      model.sourceMovingProperty.value = true;
      run(model, 1);
      model.soundSpeedProperty.value = loweredSpeed;
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < Math.round(30 / DT); i++) {
        model.step(DT);
        min = Math.min(min, model.observedFrequencyProperty.value);
        max = Math.max(max, model.observedFrequencyProperty.value);
      }
      // Bound: f · c_max / (c_e − 0.9 c_e) with the source just under 0.9 c at emission.
      const bound =
        (PHYSICS.EMITTED_FREQ * PHYSICS.SOUND_SPEED) / (PHYSICS.SOUND_SPEED * (1 - PHYSICS.MAX_SPEED_FACTOR));
      expect(min).toBeGreaterThan(0);
      expect(max).toBeLessThanOrEqual(bound + 1e-9);
    }
  });

  it("reads the train already in flight after the sound speed changes, matching the observed graph", () => {
    // Nothing moves. Fronts emitted at 343 m/s are spaced 343/f apart; after c drops to 200 m/s
    // they pass the observer at 200 m/s, so the observer hears f·200/343 until they are gone.
    const model = new DopplerEffectModel();
    run(model, 7); // the first fronts cover the 2 km to the observer in about 5.8 s
    const lowered = 200;
    model.soundSpeedProperty.value = lowered;
    run(model, 4); // fronts emitted after the change are still about 1.2 km short of the observer
    const expected = (PHYSICS.EMITTED_FREQ * lowered) / PHYSICS.SOUND_SPEED;
    expect(model.observedFrequencyProperty.value).toBeCloseTo(expected, 6);
    expect(traceFrequency(model.observedWaveformData)).toBeCloseTo(expected, 1);
  });

  it("bounds the wave history during long runs", () => {
    const model = new DopplerEffectModel();
    run(model, 120);
    // Restorable span (1000 recorded frames ≈ 16.7 s) plus one wave lifetime, at f₀
    const lifetime = model.waveMaxRadiusProperty.value / PHYSICS.SOUND_SPEED;
    expect(model.getWaveHistoryLength()).toBeLessThanOrEqual(
      Math.ceil((1000 * DT + lifetime) * PHYSICS.EMITTED_FREQ) + 1,
    );
  });

  it("restarts the current scenario, which setting the same value would not", () => {
    const model = new DopplerEffectModel();
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    run(model, 70); // the source reaches the movement bound and stops
    expect(model.sourceMovingProperty.value).toBe(false);
    model.restartScenario();
    expect(model.sourcePositionProperty.value.equals(INITIAL_POSITIONS.SOURCE)).toBe(true);
    expect(model.sourceVelocityProperty.value.x).toBe(PHYSICS.SCENARIO_SPEED);
    expect(model.sourceMovingProperty.value).toBe(true);
    expect(model.waves.length).toBe(0);
  });

  it("keeps fronts until they cross the movement bounds on a wide screen", () => {
    // About 21:9: the source and the microphone sit 15 km apart, beyond the default retirement radius.
    const model = new DopplerEffectModel();
    model.movementBoundsProperty.value = new Bounds2(-8000, -3000, 8000, 3000);
    expect(model.waveMaxRadiusProperty.value).toBeGreaterThan(WAVE.MAX_RADIUS);
    model.sourcePositionProperty.value = new Vector2(-7500, 0);
    model.microphoneEnabledProperty.value = true;
    model.microphonePositionProperty.value = new Vector2(7500, 0);
    let clicks = 0;
    for (let i = 0; i < Math.round(50 / DT); i++) {
      model.step(DT);
      clicks += model.waveDetectedProperty.value ? 1 : 0;
    }
    expect(clicks).toBeGreaterThan(0);
  });

  it("sizes the observed-frequency range for every reachable reading", () => {
    const model = new DopplerEffectModel();
    // Emit at the slowest sound speed with the source at its top speed, then hear it at the fastest.
    model.soundSpeedProperty.value = model.soundSpeedRange.min;
    model.emittedFrequencyProperty.value = model.frequencyRange.max;
    model.sourceVelocityProperty.value = new Vector2(model.soundSpeedRange.min * PHYSICS.MAX_SPEED_FACTOR, 0);
    model.sourceMovingProperty.value = true;
    run(model, 2);
    model.soundSpeedProperty.value = model.soundSpeedRange.max;
    model.observerVelocityProperty.value = new Vector2(-model.soundSpeedRange.max * PHYSICS.MAX_SPEED_FACTOR, 0);
    model.observerMovingProperty.value = true;
    let max = 0;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      model.step(DT);
      max = Math.max(max, model.observedFrequencyProperty.value);
    }
    expect(max).toBeGreaterThan(160); // the old fixed readout range topped out at 100 Hz
    expect(model.observedFrequencyRange.contains(max)).toBe(true);
  });

  it("undoes the first forward step with one step back", () => {
    const model = new DopplerEffectModel();
    model.playProperty.value = false;
    const start = model.sourcePositionProperty.value.copy();
    model.step(DT, true);
    expect(model.simulationTimeProperty.value).toBeGreaterThan(0);
    model.step(-DT, true);
    expect(model.simulationTimeProperty.value).toBe(0);
    expect(model.sourcePositionProperty.value.equals(start)).toBe(true);
  });

  it("steps backward without going below the recorded history", () => {
    const model = new DopplerEffectModel();
    model.playProperty.value = false;
    model.step(-DT, true);
    expect(model.simulationTimeProperty.value).toBe(0);
  });

  it("replays a gap-free wave train after stepping backward", () => {
    const model = new DopplerEffectModel();
    run(model, 5);
    const wavesBefore = model.waves.length;
    for (let i = 0; i < 60; i++) {
      model.step(-DT, true);
    }
    expect(model.simulationTimeProperty.value).toBeCloseTo(4, 5);
    run(model, 1);
    // Same wave count as the original run reached at t = 5 s: no gap, no duplicates
    expect(Math.abs(model.waves.length - wavesBefore)).toBeLessThanOrEqual(1);
  });

  it("graphs the emitted and Doppler-shifted observed frequencies", () => {
    const model = new DopplerEffectModel();
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    run(model, 10);
    const c = PHYSICS.SOUND_SPEED;
    const f = PHYSICS.EMITTED_FREQ;
    expect(traceFrequency(model.emittedWaveformData)).toBeCloseTo(f, 1);
    expect(traceFrequency(model.observedWaveformData)).toBeCloseTo((f * c) / (c - 100), 1);
  });

  it("puts an emitted crest at each wavefront's emission", () => {
    const model = new DopplerEffectModel();
    run(model, 3);
    const now = model.simulationTimeProperty.value;
    const newest = model.waves[model.waves.length - 1];
    const previous = model.waves[model.waves.length - 2];
    expect(newest).toBeDefined();
    if (newest === undefined || previous === undefined) {
      return;
    }
    // Consecutive fronts are one cycle apart, and each sits on a crest of the emitted trace
    expect(newest.phaseAtEmission - previous.phaseAtEmission).toBeCloseTo(2 * Math.PI, 9);
    for (const point of model.emittedWaveformData) {
      const time = now - WAVEFORM.TIME_WINDOW * (1 - point.t);
      if (time >= newest.birthTime) {
        expect(point.y).toBeCloseTo(Math.cos(2 * Math.PI * PHYSICS.EMITTED_FREQ * (time - newest.birthTime)), 6);
      }
    }
  });

  it("keeps the graphs in step with the clock after stepping backward", () => {
    const model = new DopplerEffectModel();
    model.scenarioProperty.value = Scenario.SOURCE_APPROACHING;
    run(model, 8);
    const before = model.observedWaveformData.map((point) => point.y);
    model.playProperty.value = false;
    for (let i = 0; i < 30; i++) {
      model.step(-DT, true);
    }
    for (let i = 0; i < 30; i++) {
      model.step(DT, true);
    }
    // Replaying the same steps redraws the same observed trace
    const after = model.observedWaveformData.map((point) => point.y);
    expect(after.length).toBe(before.length);
    after.forEach((y, i) => {
      expect(y).toBeCloseTo(before[i] ?? Number.NaN, 6);
    });
  });
});

describe("parameter edits across rewind", () => {
  it("restores sound speed before historical velocities", () => {
    const model = new DopplerEffectModel();
    model.sourceVelocityProperty.value = new Vector2(PHYSICS.SOUND_SPEED * 0.8, 0);
    model.sourceMovingProperty.value = true;
    model.step(DT, true);
    model.step(DT, true);
    model.soundSpeedProperty.value = PHYSICS.SOUND_SPEED / 2;
    model.step(-DT, true);
    expect(model.soundSpeedProperty.value).toBe(PHYSICS.SOUND_SPEED);
    expect(model.sourceVelocityProperty.value.magnitude).toBeCloseTo(PHYSICS.SOUND_SPEED * 0.8);
    expect(model.sourceVelocityProperty.value.magnitude).toBeLessThan(model.soundSpeedProperty.value);
  });

  it("replays identical fronts and emission phases after frequency and speed edits", () => {
    const model = new DopplerEffectModel();
    for (let i = 0; i < 100; i++) {
      model.step(DT, true);
    }
    const originalFrequency = model.emittedFrequencyProperty.value;
    const originalSpeed = model.soundSpeedProperty.value;
    const fronts = () =>
      Array.from(model.waves).map((wave) => ({
        birth: wave.birthTime,
        radius: wave.radius,
        phase: wave.phaseAtEmission,
        frequency: wave.sourceFrequency,
        x: wave.position.x,
        y: wave.position.y,
      }));
    model.emittedFrequencyProperty.value = originalFrequency * 1.5;
    model.soundSpeedProperty.value = originalSpeed * 0.75;
    model.step(DT, true);
    const expected = fronts();
    model.step(-DT, true);
    expect(model.emittedFrequencyProperty.value).toBe(originalFrequency);
    expect(model.soundSpeedProperty.value).toBe(originalSpeed);
    model.emittedFrequencyProperty.value = originalFrequency * 1.5;
    model.soundSpeedProperty.value = originalSpeed * 0.75;
    model.step(DT, true);
    expect(fronts()).toEqual(expected);
  });
});
