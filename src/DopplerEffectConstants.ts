/**
 * Constants for the Doppler Effect simulation
 *
 * Units:
 * - All distances are in meters (m)
 * - All velocities are in meters per second (m/s)
 * - All frequencies are in Hertz (Hz)
 * - All times are in seconds (s)
 * - All angles are in radians (rad)
 */

import { Bounds2, Vector2 } from "scenerystack";
import DopplerEffectNamespace from "./DopplerEffectNamespace.js";

// Definition for waveform data used in visualization
export type WaveformPoint = {
  t: number; // Position across the graph in [0, 1] (dimensionless): 0 is WAVEFORM.TIME_WINDOW ago, 1 is now
  y: number; // Amplitude in [-1, 1] (dimensionless); +1 is a crest, i.e. a wavefront
};

// Physical constants in SI units
export const PHYSICS = {
  SOUND_SPEED: 343.0, // Speed of sound in air (m/s) at room temperature
  EMITTED_FREQ: 4, // Base frequency of emitted sound (Hz)
  MIN_VELOCITY_MAG: 0.1, // Minimum velocity magnitude (m/s)
  POSITION_TO_VELOCITY_FACTOR: 0.1, // Factor to convert position difference to velocity (1/time)
  MAX_SPEED_FACTOR: 0.9, // Factor to limit maximum speed relative to sound speed
  KEYBOARD_SPEED: 100, // Speed set by the keyboard movement keys (m/s)
  SCENARIO_SPEED: 100, // Speed of each moving object in the preset scenarios (m/s)
  KEYBOARD_SOUND_SPEED_STEP: 1.0, // Sound-speed change per , / . key press (m/s)
} as const;

// Default region the source and observer may move within (in meters). The view
// replaces it with the visible area once the layout is known.
export const MOVEMENT_BOUNDS = new Bounds2(-5000, -3000, 5000, 3000);

// Wave properties
export const WAVE = {
  // Smallest radius a front is kept to (m): the diagonal of the default MOVEMENT_BOUNDS. The
  // model raises it to cover the actual movement bounds (see DopplerEffectModel.waveMaxRadiusProperty).
  MAX_RADIUS: Math.hypot(MOVEMENT_BOUNDS.width, MOVEMENT_BOUNDS.height),
  // Margin added on every side of the movement bounds when sizing the retirement radius (m), so a
  // front also reaches the microphone, which may sit in the strip outside the movement bounds.
  RETIREMENT_MARGIN: 500,
  INITIAL_OPACITY: 0.7, // Opacity of a newly emitted wavefront, fading to 0 at MAX_RADIUS (dimensionless)
  LINE_WIDTH: 2, // Stroke width of a wavefront (view px)
} as const;

// Initial positions (in meters)
export const INITIAL_POSITIONS = {
  SOURCE: new Vector2(-1000, 0), // Source starts 1000m left of center (m)
  OBSERVER: new Vector2(1000, 0), // Observer starts 1000m right of center (m)
  MICROPHONE: new Vector2(0, 20), // Microphone starts just above center (m)
  // The perpendicular scenario starts the source below the line of sight, so that it crosses it (m)
  PERPENDICULAR_SOURCE: new Vector2(-1000, -1000),
} as const;

// Time speed constants for simulation
export const TIME_SPEED = {
  SLOW: 0.25, // Slow simulation speed (dimensionless)
  NORMAL: 1.0, // Normal simulation speed (dimensionless)
  HISTORY_BUFFER_SIZE: 1000, // Number of simulation steps to store for time reversal
} as const;

// Scale factors for converting between model and view coordinates
export const SCALE = {
  // Time scaling: 1 second in model time = 1 seconds in real time
  TIME: 1, // Dimensionless scaling factor

  // Velocity visualization scaling
  // This scales the velocity vectors to make them more visible on screen
  VELOCITY_VECTOR: 10, // Dimensionless scaling factor

  // Scale factor for converting between model and view coordinates (0.1 "pixels" per meter)
  MODEL_VIEW: 0.1, // Pixels per meter (pixels/m)
} as const;

// Emitted / observed waveform graphs. Samples sit on a fixed model-time grid, so the
// graphs' time axis is uniform whatever the frame rate or time speed.
export const WAVEFORM = {
  TIME_WINDOW: 2, // Model time spanned by each graph, newest at the right edge (s)
  SAMPLE_INTERVAL: 1 / 200, // Model time between recorded samples (s)
  GRID_INTERVAL: 0.5, // Model time between the graphs' vertical grid lines (s)
} as const;

// Emitted-frequency changes, all in hertz (Hz)
export const FREQUENCY_STEP = {
  FINE: 0.1, // Slider resolution, arrow buttons, Shift+arrow on the slider, and the +/- keys
  NORMAL: 0.5, // Arrow key on the slider
  PAGE: 1, // Page Up / Page Down on the slider
} as const;

// Frequency readouts and the shift label
export const FREQUENCY_READOUT = {
  DECIMAL_PLACES: 1, // Decimals shown for every frequency, in hertz
  // Smallest difference reported as a Doppler shift (Hz): half the last displayed digit, so the
  // label never contradicts the readouts and rounding error never counts as a shift.
  SHIFT_TOLERANCE: 0.05,
} as const;

/**
 * Trail-related constants
 */
export const TRAIL = {
  // Maximum age of drawn trail points in seconds
  MAX_AGE: 5,

  // Interval between trail samples in seconds
  SAMPLE_INTERVAL: 0.1,

  // Default trail width in pixels
  DEFAULT_WIDTH: 2,

  // Default trail opacity
  DEFAULT_OPACITY: 0.7,
} as const;

DopplerEffectNamespace.register("DopplerEffectConstants", {
  PHYSICS,
  WAVE,
  MOVEMENT_BOUNDS,
  INITIAL_POSITIONS,
  TIME_SPEED,
  SCALE,
  WAVEFORM,
  FREQUENCY_STEP,
  FREQUENCY_READOUT,
  TRAIL,
});
