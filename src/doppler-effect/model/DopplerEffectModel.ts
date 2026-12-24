import {
  BooleanProperty,
  type Bounds2,
  createObservableArray,
  DerivedProperty,
  Emitter,
  Enumeration,
  EnumerationProperty,
  EnumerationValue,
  NumberProperty,
  type ObservableArray,
  Property,
  Range,
  RangeWithValue,
  TimeSpeed,
  type TReadOnlyProperty,
  Vector2,
} from "scenerystack";
import {
  FREQUENCY_READOUT,
  INITIAL_POSITIONS,
  MOVEMENT_BOUNDS,
  PHYSICS,
  SCALE,
  TIME_SPEED,
  WAVE,
  type WaveformPoint,
} from "../../DopplerEffectConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { DopplerEffectPreferencesModel } from "../../preferences/DopplerEffectPreferencesModel.js";
import dopplerEffectQueryParameters from "../../preferences/dopplerEffectQueryParameters.js";
import { DopplerCalculator } from "./DopplerCalculator.js";
import type { Wave } from "./Wave.js";

export type { Wave } from "./Wave.js";

import { MovableObject, type PositionHistoryPoint } from "./MovableObject.js";
import { WaveformManager } from "./WaveformManager.js";
import { WaveGenerator } from "./WaveGenerator.js";

// Export the Wave type
// Position history points type — canonical definition lives in MovableObject.ts
export type { PositionHistoryPoint } from "./MovableObject.js";

// Simulation state history type for time reversal.
// Waves are intentionally not snapshotted here: wave restoration is handled by
// WaveGenerator's own history (see restoreSimulationState), so the source/observer
// kinematics, physical parameters and emission clock are retained together.
type SimulationState = {
  time: number;
  soundSpeed: number;
  emittedFrequency: number;
  emissionState: ReturnType<WaveGenerator["getEmissionState"]>;
  sourcePosition: Vector2;
  observerPosition: Vector2;
  sourceVelocity: Vector2;
  observerVelocity: Vector2;
  sourceMoving: boolean;
  observerMoving: boolean;
};

export class Scenario extends EnumerationValue {
  // String property for display name
  public readonly displayNameProperty: TReadOnlyProperty<string>;

  // Constructor with string properties
  public constructor(displayNameProperty: TReadOnlyProperty<string>) {
    super();

    this.displayNameProperty = displayNameProperty;
  }

  // Static initialization for each scenario type
  public static readonly FREE_PLAY = new Scenario(
    StringManager.getInstance().getScenarioStrings().freePlayStringProperty,
  );

  public static readonly SOURCE_APPROACHING = new Scenario(
    StringManager.getInstance().getScenarioStrings().sourceApproachingStringProperty,
  );

  public static readonly SOURCE_RECEDING = new Scenario(
    StringManager.getInstance().getScenarioStrings().sourceRecedingStringProperty,
  );

  public static readonly OBSERVER_APPROACHING = new Scenario(
    StringManager.getInstance().getScenarioStrings().observerApproachingStringProperty,
  );

  public static readonly OBSERVER_RECEDING = new Scenario(
    StringManager.getInstance().getScenarioStrings().observerRecedingStringProperty,
  );

  public static readonly SAME_DIRECTION = new Scenario(
    StringManager.getInstance().getScenarioStrings().sameDirectionStringProperty,
  );

  public static readonly PERPENDICULAR = new Scenario(
    StringManager.getInstance().getScenarioStrings().perpendicularStringProperty,
  );

  // Gets a list of keys, values and mapping between them. For use in EnumerationProperty
  public static readonly enumeration = new Enumeration(Scenario);
}

/** How the sound heard compares with the same sound as it left the source. */
export type DopplerShift = "higher" | "lower" | "none";

type ScenarioConfig = {
  readonly sourcePosition?: Vector2; // where the source starts, if not INITIAL_POSITIONS.SOURCE (m)
  readonly sourceVelocity: Vector2;
  readonly observerVelocity: Vector2;
  readonly sourceMoving: boolean;
  readonly observerMoving: boolean;
};

const SCENARIO_CONFIGS = new Map<Scenario, ScenarioConfig>([
  [
    Scenario.FREE_PLAY,
    {
      sourceVelocity: new Vector2(0, 0),
      observerVelocity: new Vector2(0, 0),
      sourceMoving: false,
      observerMoving: false,
    },
  ],
  [
    Scenario.SOURCE_APPROACHING,
    {
      sourceVelocity: new Vector2(PHYSICS.SCENARIO_SPEED, 0),
      observerVelocity: new Vector2(0, 0),
      sourceMoving: true,
      observerMoving: false,
    },
  ],
  [
    Scenario.SOURCE_RECEDING,
    {
      sourceVelocity: new Vector2(-PHYSICS.SCENARIO_SPEED, 0),
      observerVelocity: new Vector2(0, 0),
      sourceMoving: true,
      observerMoving: false,
    },
  ],
  [
    Scenario.OBSERVER_APPROACHING,
    {
      sourceVelocity: new Vector2(0, 0),
      observerVelocity: new Vector2(-PHYSICS.SCENARIO_SPEED, 0),
      sourceMoving: false,
      observerMoving: true,
    },
  ],
  [
    Scenario.OBSERVER_RECEDING,
    {
      sourceVelocity: new Vector2(0, 0),
      observerVelocity: new Vector2(PHYSICS.SCENARIO_SPEED, 0),
      sourceMoving: false,
      observerMoving: true,
    },
  ],
  [
    Scenario.SAME_DIRECTION,
    {
      sourceVelocity: new Vector2(PHYSICS.SCENARIO_SPEED, 0),
      observerVelocity: new Vector2(PHYSICS.SCENARIO_SPEED, 0),
      sourceMoving: true,
      observerMoving: true,
    },
  ],
  [
    Scenario.PERPENDICULAR,
    {
      sourcePosition: INITIAL_POSITIONS.PERPENDICULAR_SOURCE,
      sourceVelocity: new Vector2(0, PHYSICS.SCENARIO_SPEED),
      observerVelocity: new Vector2(0, 0),
      sourceMoving: true,
      observerMoving: false,
    },
  ],
]);

/**
 * Model for the Doppler Effect simulation
 *
 * This model is the main coordinator for the simulation, connecting the various
 * specialized classes that handle different aspects of the simulation.
 */
export class DopplerEffectModel {
  // Properties for physics simulation
  public readonly soundSpeedProperty: NumberProperty; // in meters per second (m/s)
  public readonly emittedFrequencyProperty: NumberProperty; // in Hertz (Hz)
  public readonly scenarioProperty: EnumerationProperty<Scenario>;
  public readonly timeSpeedProperty: EnumerationProperty<TimeSpeed>; // dimensionless factor
  public readonly soundSpeedRange: RangeWithValue; // in meters per second (m/s)
  public readonly frequencyRange: RangeWithValue; // in Hertz (Hz)
  // Every value the observed frequency can take, in Hertz (Hz), for sizing its readout
  public readonly observedFrequencyRange: Range;

  // Microphone properties
  public readonly microphonePositionProperty: Property<Vector2>; // Vector2 position of microphone
  public readonly microphoneEnabledProperty: BooleanProperty; // Whether microphone is enabled
  public readonly singleKeyShortcutsEnabledProperty: TReadOnlyProperty<boolean>; // From Preferences (WCAG 2.1.4)
  // Emits after each step in which fronts passed the enabled microphone, with how many did
  public readonly wavesDetectedEmitter: Emitter<[number]>;

  // Region the source and observer may move within, in meters (m). The view keeps it
  // matched to the visible area so moving objects stop at the screen edge.
  public readonly movementBoundsProperty: Property<Bounds2>;

  // Radius at which a front is retired, in meters (m): large enough that a front reaches any point
  // of the movement bounds (plus WAVE.RETIREMENT_MARGIN around them) from anywhere inside them.
  public readonly waveMaxRadiusProperty: TReadOnlyProperty<number>;

  // Source and observer objects
  private readonly source: MovableObject; // position in meters (m)
  private readonly observer: MovableObject; // position in meters (m)

  // For convenience, expose properties directly
  public readonly sourcePositionProperty; // in meters (m)
  public readonly sourceVelocityProperty; // in meters per second (m/s)
  public readonly sourceMovingProperty;
  public readonly observerPositionProperty; // in meters (m)
  public readonly observerVelocityProperty; // in meters per second (m/s)
  public readonly observerMovingProperty;

  // Distance between source and observer
  public readonly sourceObserverDistanceProperty: TReadOnlyProperty<number>;

  // Simulation state properties
  public readonly simulationTimeProperty: NumberProperty; // in seconds (s)
  // In Hertz (Hz). Equal to the emitted frequency until the first front arrives; check
  // dopplerShiftProperty (null until then) before presenting it as something the observer hears.
  public readonly observedFrequencyProperty: NumberProperty;
  // Frequency at which the sound now arriving left the source, in Hertz (Hz), or null before any
  // front has arrived. It differs from emittedFrequencyProperty while older sound is in flight.
  private readonly arrivingSourceFrequencyProperty: Property<number | null>;
  // Shift of the sound now arriving, or null before any front has reached the observer
  public readonly dopplerShiftProperty: TReadOnlyProperty<DopplerShift | null>;
  public readonly playProperty: BooleanProperty;

  // Time reversal properties
  private simulationStateHistory: SimulationState[] = [];

  // Wave collection
  public readonly waves: ObservableArray<Wave>; // radius in meters (m)

  // Specialized component classes
  private readonly waveGenerator: WaveGenerator;
  private readonly waveformManager: WaveformManager;
  private readonly dopplerCalculator: DopplerCalculator;

  /** Number of fronts kept for time reversal (after pruning). */
  public getWaveHistoryLength(): number {
    return this.waveGenerator.getWaveHistoryLength();
  }

  // Expose waveform data for view access
  public get emittedWaveformData(): WaveformPoint[] {
    return this.waveformManager.emittedWaveformData;
  }

  public get observedWaveformData(): WaveformPoint[] {
    return this.waveformManager.observedWaveformData;
  }

  // Expose position history for view access
  public get sourceTrail(): PositionHistoryPoint[] {
    return this.source.getTrailPoints(this.simulationTimeProperty.value);
  }

  public get observerTrail(): PositionHistoryPoint[] {
    return this.observer.getTrailPoints(this.simulationTimeProperty.value);
  }

  private readonly preferences: DopplerEffectPreferencesModel | undefined;

  /**
   * Constructor for the Doppler Effect DopplerEffectModel
   * @param preferences Sim preferences; the microphone preference sets (and live-updates) the microphone state
   */
  public constructor(preferences?: DopplerEffectPreferencesModel) {
    this.preferences = preferences;
    // Initialize physics properties
    this.soundSpeedProperty = new NumberProperty(PHYSICS.SOUND_SPEED);
    this.emittedFrequencyProperty = new NumberProperty(PHYSICS.EMITTED_FREQ);
    this.soundSpeedRange = new RangeWithValue(PHYSICS.SOUND_SPEED * 0.5, PHYSICS.SOUND_SPEED * 2, PHYSICS.SOUND_SPEED);
    this.frequencyRange = new RangeWithValue(
      PHYSICS.EMITTED_FREQ * 0.2,
      PHYSICS.EMITTED_FREQ * 2,
      PHYSICS.EMITTED_FREQ,
    );

    // Highest reading: a front emitted at the slowest sound speed by a source at MAX_SPEED_FACTOR·c
    // (wavelength (1 − k)·c_min / f), met at the fastest sound speed by an observer approaching at
    // MAX_SPEED_FACTOR·c. Readings are always positive (see DopplerCalculator).
    const k = PHYSICS.MAX_SPEED_FACTOR;
    this.observedFrequencyRange = new Range(
      0,
      (this.frequencyRange.max * (1 + k) * this.soundSpeedRange.max) / ((1 - k) * this.soundSpeedRange.min),
    );
    this.scenarioProperty = new EnumerationProperty(Scenario.FREE_PLAY);
    this.timeSpeedProperty = new EnumerationProperty(TimeSpeed.NORMAL);

    // Initialize microphone properties
    this.microphonePositionProperty = new Property<Vector2>(INITIAL_POSITIONS.MICROPHONE);
    this.microphoneEnabledProperty = new BooleanProperty(
      preferences?.microphoneEnabledProperty.value ?? dopplerEffectQueryParameters.microphoneEnabled,
    );
    this.wavesDetectedEmitter = new Emitter<[number]>({ parameters: [{ valueType: "number" }] });
    this.singleKeyShortcutsEnabledProperty =
      preferences?.singleKeyShortcutsEnabledProperty ??
      new BooleanProperty(dopplerEffectQueryParameters.singleKeyShortcuts);

    // Initialize simulation state
    this.simulationTimeProperty = new NumberProperty(0);
    this.observedFrequencyProperty = new NumberProperty(PHYSICS.EMITTED_FREQ);
    this.arrivingSourceFrequencyProperty = new Property<number | null>(null);
    this.dopplerShiftProperty = new DerivedProperty(
      [this.observedFrequencyProperty, this.arrivingSourceFrequencyProperty],
      (observed, arriving): DopplerShift | null => {
        if (arriving === null) {
          return null;
        }
        const difference = observed - arriving; // in Hertz (Hz)
        if (Math.abs(difference) < FREQUENCY_READOUT.SHIFT_TOLERANCE) {
          return "none";
        }
        return difference > 0 ? "higher" : "lower";
      },
    );
    this.playProperty = new BooleanProperty(true);

    // Create the wave array
    this.waves = createObservableArray<Wave>([]);

    // Initialize source and observer
    this.movementBoundsProperty = new Property<Bounds2>(MOVEMENT_BOUNDS);
    this.waveMaxRadiusProperty = new DerivedProperty([this.movementBoundsProperty], (bounds) =>
      Math.max(
        WAVE.MAX_RADIUS,
        Math.hypot(bounds.width + 2 * WAVE.RETIREMENT_MARGIN, bounds.height + 2 * WAVE.RETIREMENT_MARGIN),
      ),
    );
    this.source = new MovableObject(INITIAL_POSITIONS.SOURCE, this.movementBoundsProperty);
    this.observer = new MovableObject(INITIAL_POSITIONS.OBSERVER, this.movementBoundsProperty);

    // The microphone is kept inside the same region, so it is never hidden or left off screen
    this.movementBoundsProperty.lazyLink((bounds) => {
      if (!bounds.containsPoint(this.microphonePositionProperty.value)) {
        this.microphonePositionProperty.value = bounds.closestPointTo(this.microphonePositionProperty.value);
      }
    });

    // Link properties for direct access
    this.sourcePositionProperty = this.source.positionProperty;
    this.sourceVelocityProperty = this.source.velocityProperty;
    this.sourceMovingProperty = this.source.movingProperty;
    this.observerPositionProperty = this.observer.positionProperty;
    this.observerVelocityProperty = this.observer.velocityProperty;
    this.observerMovingProperty = this.observer.movingProperty;

    // Create the source-observer distance property
    this.sourceObserverDistanceProperty = new DerivedProperty(
      [this.sourcePositionProperty, this.observerPositionProperty],
      (sourcePosition: Vector2, observerPosition: Vector2) => {
        return sourcePosition.distance(observerPosition);
      },
    );

    // Create specialized component classes
    this.waveformManager = new WaveformManager();
    this.dopplerCalculator = new DopplerCalculator();

    this.waveGenerator = new WaveGenerator(
      this.waves,
      () => this.simulationTimeProperty.value,
      () => this.sourcePositionProperty.value,
      () => this.sourceVelocityProperty.value,
      () => this.emittedFrequencyProperty.value,
      () => this.soundSpeedProperty.value,
      () => this.waveMaxRadiusProperty.value,
    );

    // Add listeners
    this.scenarioProperty.lazyLink((scenario) => {
      this.applyScenario(scenario);
    });

    // Changing the preference updates the live microphone state immediately (not only on Reset All)
    preferences?.microphoneEnabledProperty.lazyLink((enabled) => {
      this.microphoneEnabledProperty.value = enabled;
    });

    // Keep both objects subsonic when the sound speed is lowered, matching the drag
    // limit, so the Doppler denominator (c - v_s) can never reach zero or go negative.
    this.soundSpeedProperty.lazyLink((soundSpeed) => {
      const maxSpeed = soundSpeed * PHYSICS.MAX_SPEED_FACTOR;
      for (const velocityProperty of [this.sourceVelocityProperty, this.observerVelocityProperty]) {
        if (velocityProperty.value.magnitude > maxSpeed) {
          velocityProperty.value = velocityProperty.value.withMagnitude(maxSpeed);
        }
      }
    });
  }

  /**
   * Reset the simulation to initial state
   */
  public reset(): void {
    // Reset properties
    this.scenarioProperty.reset();
    this.soundSpeedProperty.reset();
    this.emittedFrequencyProperty.reset();
    this.timeSpeedProperty.reset();
    this.simulationTimeProperty.reset();
    this.observedFrequencyProperty.reset();
    this.arrivingSourceFrequencyProperty.reset();
    this.playProperty.reset();

    // Reset microphone properties
    this.microphonePositionProperty.reset();
    this.microphoneEnabledProperty.reset();
    if (this.preferences) {
      this.microphoneEnabledProperty.value = this.preferences.microphoneEnabledProperty.value;
    }

    // Reset source and observer (also clears their trail history)
    this.source.reset(INITIAL_POSITIONS.SOURCE);
    this.observer.reset(INITIAL_POSITIONS.OBSERVER);

    // Clear simulation state history
    this.simulationStateHistory = [];

    // Reset components
    this.waveGenerator.reset();
    this.waveformManager.reset(this.simulationTimeProperty.value, this.waveGenerator.getEmittedPhase());
  }

  /**
   * Get the numeric value associated with the current TimeSpeed enum value
   */
  private getTimeSpeedValue(): number {
    switch (this.timeSpeedProperty.value) {
      case TimeSpeed.SLOW:
        return TIME_SPEED.SLOW;
      default:
        return TIME_SPEED.NORMAL;
    }
  }

  /**
   * Update the simulation state based on elapsed time
   * @param dt - elapsed time in seconds (real time) (s)
   * @param force - optional parameter to force stepping even when paused
   */
  public step(dt: number, force: boolean = false): void {
    if (!(this.playProperty.value || force)) {
      return;
    }

    // Apply time scaling
    const timeSpeedValue = this.getTimeSpeedValue();
    const modelDt = dt * SCALE.TIME * timeSpeedValue; // in seconds (s)

    // Check if we're reversing time
    if (modelDt < 0) {
      this.handleTimeReversal(modelDt);
      return;
    }

    // Record the starting state once, so Step Back can return to it after the first step.
    if (this.simulationStateHistory.length === 0) {
      this.storeSimulationState();
    }

    // Update simulation time
    this.simulationTimeProperty.value += modelDt; // in seconds (s)
    const currentTime = this.simulationTimeProperty.value;

    // Update positions (also records trail history internally)
    this.source.updatePosition(modelDt, currentTime);
    this.observer.updatePosition(modelDt, currentTime);

    // Expand the existing fronts, then emit this step's new ones (which start part-grown)
    this.waveGenerator.updateWaves(currentTime, modelDt);
    this.waveGenerator.generateWaves();

    // Check for waves at microphone
    const detectedCount = this.microphoneEnabledProperty.value
      ? this.waveGenerator.countWavesCrossing(this.microphonePositionProperty.value, modelDt)
      : 0;

    // Calculate Doppler effect and record the waveforms
    this.waveformManager.record(currentTime, this.waveGenerator.getEmittedPhase(), this.updateObservedSignal());

    // Snapshot after emission so rewind restores the exact clock for this frame.
    this.storeSimulationState();

    if (detectedCount > 0) {
      this.wavesDetectedEmitter.emit(detectedCount);
    }
  }

  /**
   * Handle time reversal by restoring previous simulation states
   * @param modelDt - elapsed time in seconds (model time) (s)
   */
  private handleTimeReversal(modelDt: number): void {
    const currentTime = this.simulationTimeProperty.value;

    // Find the recorded state closest to the target time (negative dt means going backward).
    // Only strictly earlier states count, so stepping back stops at the start of the history
    // instead of driving the clock into negative / unrecorded time.
    const closestState = this.findClosestEarlierState(currentTime + modelDt, currentTime);
    if (closestState === null) {
      return;
    }

    // Forget everything recorded after the restored time, so playing forward again
    // records a single consistent timeline (no stale future states, trail or waves).
    this.simulationStateHistory = this.simulationStateHistory.filter((state) => state.time <= closestState.time);
    this.source.rewindTo(closestState.time);
    this.observer.rewindTo(closestState.time);

    // Restore the simulation to this state; the clock lands exactly on the snapshot time
    // so positions, waves and time agree.
    this.restoreSimulationState(closestState);
    this.simulationTimeProperty.value = closestState.time;

    // Show the waveforms as they were at that time
    this.waveformManager.rewindTo(closestState.time, this.waveGenerator.getEmittedPhase(), this.updateObservedSignal());
  }

  /**
   * Store the current simulation state for time reversal
   */
  private storeSimulationState(): void {
    // Create a deep copy of the current kinematic state
    const currentState: SimulationState = {
      time: this.simulationTimeProperty.value,
      soundSpeed: this.soundSpeedProperty.value,
      emittedFrequency: this.emittedFrequencyProperty.value,
      emissionState: this.waveGenerator.getEmissionState(),
      sourcePosition: this.sourcePositionProperty.value.copy(),
      observerPosition: this.observerPositionProperty.value.copy(),
      sourceVelocity: this.sourceVelocityProperty.value.copy(),
      observerVelocity: this.observerVelocityProperty.value.copy(),
      sourceMoving: this.sourceMovingProperty.value,
      observerMoving: this.observerMovingProperty.value,
    };

    // Add to history
    this.simulationStateHistory.push(currentState);

    // Limit history size, and let the wave history forget waves no restorable time needs
    if (this.simulationStateHistory.length > TIME_SPEED.HISTORY_BUFFER_SIZE) {
      this.simulationStateHistory.shift();
    }
    const oldestState = this.simulationStateHistory[0];
    if (oldestState !== undefined) {
      this.waveGenerator.pruneHistory(oldestState.time);
      this.waveformManager.pruneHistory(oldestState.time);
      this.source.pruneHistory(oldestState.time);
      this.observer.pruneHistory(oldestState.time);
    }
  }

  /**
   * Find the simulation state closest to a target time among those recorded before a cutoff
   * (so a step back always moves, even when the step is smaller than the recorded spacing)
   * @param targetTime - The time to find the closest state for
   * @param beforeTime - Only states strictly earlier than this time are considered
   * @returns The closest simulation state or null if none found
   */
  private findClosestEarlierState(targetTime: number, beforeTime: number): SimulationState | null {
    let closestState: SimulationState | null = null;
    let minTimeDiff = Number.POSITIVE_INFINITY;
    for (const state of this.simulationStateHistory) {
      if (state.time >= beforeTime) {
        continue;
      }
      const timeDiff = Math.abs(state.time - targetTime);
      if (timeDiff < minTimeDiff) {
        minTimeDiff = timeDiff;
        closestState = state;
      }
    }
    return closestState;
  }

  /**
   * Restore the simulation to a previous state
   * @param state - The simulation state to restore
   */
  private restoreSimulationState(state: SimulationState): void {
    // Restore the medium first; its clamp must not act on the restored velocities.
    this.soundSpeedProperty.value = state.soundSpeed;
    this.emittedFrequencyProperty.value = state.emittedFrequency;

    // Restore positions and velocities (the bounds may have shrunk since the state was recorded)
    const bounds = this.movementBoundsProperty.value;
    this.sourcePositionProperty.value = bounds.closestPointTo(state.sourcePosition);
    this.observerPositionProperty.value = bounds.closestPointTo(state.observerPosition);
    this.sourceVelocityProperty.value = state.sourceVelocity.copy();
    this.observerVelocityProperty.value = state.observerVelocity.copy();
    this.sourceMovingProperty.value = state.sourceMoving;
    this.observerMovingProperty.value = state.observerMoving;

    // Rewind the emission clock and rebuild the waves alive at that time
    this.waveGenerator.rewindTo(state.time, state.emissionState);
  }

  /**
   * Update the observed frequency and find the phase the observer hears
   * @returns Phase at the observer in radians (rad), or null if no front has reached it yet
   */
  private updateObservedSignal(): number | null {
    const signal = this.dopplerCalculator.findObservedSignal(
      this.waves,
      this.observerPositionProperty.value,
      this.waveGenerator.getNextFront(),
    );

    // With nothing arriving there is no shift to report, so the observed frequency falls back
    // to the emitted one rather than keeping a stale value from a previous configuration.
    if (signal === null) {
      this.arrivingSourceFrequencyProperty.value = null;
      this.observedFrequencyProperty.value = this.emittedFrequencyProperty.value;
      return null;
    }

    // The readout is the instantaneous Doppler formula for the front now passing the observer
    this.observedFrequencyProperty.value = this.dopplerCalculator.calculateObservedFrequency(
      signal.wave,
      this.observerPositionProperty.value,
      this.observerVelocityProperty.value,
      this.soundSpeedProperty.value,
    );
    this.arrivingSourceFrequencyProperty.value = signal.wave.sourceFrequency;
    return signal.phase;
  }

  /**
   * Start the current scenario over (positions, velocities, waves and graphs), as choosing it
   * again would; setting scenarioProperty to its current value does not notify.
   */
  public restartScenario(): void {
    this.applyScenario(this.scenarioProperty.value);
  }

  /**
   * Put the objects at their starting positions for a scenario and set them moving
   */
  private configureScenario(scenario: Scenario): void {
    const config = SCENARIO_CONFIGS.get(scenario) ?? {
      sourceVelocity: new Vector2(0, 0),
      observerVelocity: new Vector2(0, 0),
      sourceMoving: false,
      observerMoving: false,
    };
    // Resetting also clears the trails, so no line is drawn from the old positions
    this.source.reset(config.sourcePosition ?? INITIAL_POSITIONS.SOURCE);
    this.observer.reset(INITIAL_POSITIONS.OBSERVER);

    this.sourceVelocityProperty.value = config.sourceVelocity.copy();
    this.observerVelocityProperty.value = config.observerVelocity.copy();
    this.sourceMovingProperty.value = config.sourceMoving;
    this.observerMovingProperty.value = config.observerMoving;
  }

  /**
   * Apply the current scenario settings
   * This is called when the scenario property changes
   * @param scenario - the scenario to apply
   */
  private applyScenario(scenario: Scenario): void {
    // Apply the scenario without resetting the entire simulation

    // Reset components
    this.waveGenerator.reset();
    this.waveformManager.reset(this.simulationTimeProperty.value, this.waveGenerator.getEmittedPhase());
    this.simulationStateHistory = [];
    this.arrivingSourceFrequencyProperty.value = null;
    this.observedFrequencyProperty.value = this.emittedFrequencyProperty.value;

    // Configure positions and velocities for the specific scenario
    this.configureScenario(scenario);
  }
}
