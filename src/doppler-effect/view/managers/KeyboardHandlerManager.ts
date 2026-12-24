/**
 * KeyboardHandlerManager.ts
 *
 * Manages keyboard input handlers for the Doppler Effect simulation.
 */

import { type Property, type TReadOnlyProperty, Vector2 } from "scenerystack";
import { roundToInterval } from "scenerystack/dot";
import type { Node, OneKeyStroke } from "scenerystack/scenery";
import { FREQUENCY_STEP, PHYSICS } from "../../../DopplerEffectConstants.js";
import { Scenario } from "../../model/DopplerEffectModel.js";
import {
  DopplerEffectHotkeyData,
  keyStrokeFromKeyboardEvent,
  SOUND_SPEED_DOWN_STROKE,
} from "../DopplerEffectHotkeyData.js";

/** Minimal numeric range shape (satisfied by RangeWithValue). */
type NumericRange = { min: number; max: number };

/** Input types that take no typed characters: sliders, checkboxes, radio buttons and buttons. */
const NON_TEXT_INPUT_TYPES = ["range", "checkbox", "radio", "button"];

/**
 * Whether the element that has focus uses this key itself, so the sim-wide shortcut must not act
 * on it as well. This depends on what the element does, not on whether it can be focused:
 * SceneryStack focuses the screen's title heading at startup, and that uses no keys at all.
 */
function isKeyOwnedByTarget(target: EventTarget | null, stroke: OneKeyStroke): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const isArrow = stroke.startsWith("arrow");
  const isSpace = DopplerEffectHotkeyData.playPause.hasKeyStroke(stroke);
  const role = target.getAttribute("role");

  // The source, observer and microphone move with the arrow keys and W/A/D.
  if (role === "application") {
    return DopplerEffectHotkeyData.move.hasKeyStroke(stroke);
  }
  // An open combo box list moves through its options and picks one.
  if (role === "option" || role === "listbox") {
    return isArrow || isSpace;
  }
  if (target instanceof HTMLInputElement && NON_TEXT_INPUT_TYPES.includes(target.type)) {
    return (isArrow && (target.type === "range" || target.type === "radio")) || (isSpace && target.type !== "range");
  }
  if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable) {
    return true;
  }
  return target.tagName === "BUTTON" && isSpace;
}

/**
 * Whether holding the key down should keep acting. The others are toggles or one-shot actions.
 */
function isRepeatable(stroke: OneKeyStroke): boolean {
  return (
    DopplerEffectHotkeyData.adjustFrequency.hasKeyStroke(stroke) ||
    DopplerEffectHotkeyData.adjustSoundSpeed.hasKeyStroke(stroke)
  );
}

/**
 * Callback type for keyboard handling events
 */
type KeyboardCallbacks = {
  onSourceSelected: () => void;
  onObserverSelected: () => void;
  onToggleTrails: () => void;
  onStop: () => void;
  onShowHelp: () => void;
  onReset: () => void;
  onRestartScenario: () => void;
};

/**
 * Maps preset number keys to the scenario they load
 */
const SCENARIO_BY_KEY: Record<string, Scenario> = {
  "1": Scenario.SOURCE_APPROACHING,
  "2": Scenario.SOURCE_RECEDING,
  "3": Scenario.OBSERVER_APPROACHING,
  "4": Scenario.OBSERVER_RECEDING,
  "5": Scenario.SAME_DIRECTION,
  "6": Scenario.PERPENDICULAR,
  "0": Scenario.FREE_PLAY,
};

/**
 * Manager for handling keyboard input
 */
export class KeyboardHandlerManager {
  // Stored so the global listener can be removed and re-attachment is idempotent
  // (attaching twice would otherwise stack duplicate listeners that never get freed).
  private windowKeydownListener: ((event: KeyboardEvent) => void) | null = null;

  /**
   * Attach keyboard event handlers
   *
   * @param target - Node that owns the shortcuts (the screen view). While a modal dialog is open
   *   joist hides the screen views from the PDOM, and the shortcuts stop with them.
   * @param enabledProperty - The single-key-shortcuts preference; false turns every shortcut off
   *   (WCAG 2.1.4, Character Key Shortcuts)
   * @param callbacks - Callback functions for various keyboard actions
   * @param playProperty - Property for simulation play state
   * @param sourceVelocityProperty - Model property for source velocity
   * @param observerVelocityProperty - Model property for observer velocity
   * @param sourceMovingProperty - Model property for source moving state
   * @param observerMovingProperty - Model property for observer moving state
   * @param emittedFrequencyProperty - Model property for emitted frequency
   * @param soundSpeedProperty - Model property for sound speed
   * @param frequencyRange - Allowed range for the emitted frequency (Hz)
   * @param soundSpeedRange - Allowed range for the sound speed (m/s)
   * @param microphoneEnabledProperty - Model property for microphone state
   * @param selectedObjectProperty - Property indicating currently selected object
   * @param scenarioProperty - Property for the current scenario
   */
  public attachKeyboardHandlers(
    target: Node,
    enabledProperty: TReadOnlyProperty<boolean>,
    callbacks: KeyboardCallbacks,
    playProperty: Property<boolean>,
    sourceVelocityProperty: Property<Vector2>,
    observerVelocityProperty: Property<Vector2>,
    sourceMovingProperty: Property<boolean>,
    observerMovingProperty: Property<boolean>,
    emittedFrequencyProperty: Property<number>,
    soundSpeedProperty: Property<number>,
    frequencyRange: NumericRange,
    soundSpeedRange: NumericRange,
    microphoneEnabledProperty: Property<boolean>,
    selectedObjectProperty: Property<"source" | "observer">,
    scenarioProperty: Property<Scenario>,
  ): void {
    // Create a shared handler function for keydown events, dispatching to
    // focused helpers grouped by the kind of action each key triggers.
    const handleKeydown = (key: OneKeyStroke) => {
      this.handleObjectSelection(key, selectedObjectProperty, callbacks);
      this.handleMovement(
        key,
        selectedObjectProperty,
        sourceVelocityProperty,
        observerVelocityProperty,
        sourceMovingProperty,
        observerMovingProperty,
      );
      this.handleActions(key, callbacks, playProperty, microphoneEnabledProperty);
      this.handleScenarioPresets(key, scenarioProperty, callbacks);
      this.handleAdjustments(key, emittedFrequencyProperty, soundSpeedProperty, frequencyRange, soundSpeedRange);
    };

    // A single window keydown listener drives the sim-wide shortcuts. It is not a
    // KeyboardListener.createGlobal because the sound-speed-down key (comma) has no
    // SceneryStack key name; it reproduces that listener's gating instead. Re-attaching
    // removes any previous listener first so handlers can never stack or leak.
    this.detachKeyboardHandlers();
    this.windowKeydownListener = (event: KeyboardEvent) => {
      // Off in Preferences, or behind a modal dialog (Preferences, Keyboard Shortcuts, About):
      // the keys belong to the dialog, not to the sim underneath it.
      if (!(enabledProperty.value && target.pdomVisible)) {
        return;
      }
      // Leave Ctrl/Cmd/Alt combinations (browser zoom, reload, …) to the browser.
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      // Every shortcut is matched against DopplerEffectHotkeyData (the keyboard-help rows).
      // A focused control keeps the keys it uses for itself.
      const stroke = keyStrokeFromKeyboardEvent(event);
      if (stroke && !(event.repeat && !isRepeatable(stroke)) && !isKeyOwnedByTarget(event.target, stroke)) {
        handleKeydown(stroke);
      }
    };
    window.addEventListener("keydown", this.windowKeydownListener);
  }

  /**
   * Remove the global keyboard listener, if one is attached.
   */
  public detachKeyboardHandlers(): void {
    if (this.windowKeydownListener) {
      window.removeEventListener("keydown", this.windowKeydownListener);
      this.windowKeydownListener = null;
    }
  }

  /**
   * Select the source or observer object
   */
  private handleObjectSelection(
    key: OneKeyStroke,
    selectedObjectProperty: Property<"source" | "observer">,
    callbacks: KeyboardCallbacks,
  ): void {
    if (DopplerEffectHotkeyData.selectSource.hasKeyStroke(key)) {
      selectedObjectProperty.value = "source";
      callbacks.onSourceSelected();
    } else if (DopplerEffectHotkeyData.selectObserver.hasKeyStroke(key)) {
      selectedObjectProperty.value = "observer";
      callbacks.onObserverSelected();
    }
  }

  /**
   * Apply arrow/WASD movement to the currently selected object
   */
  private handleMovement(
    key: OneKeyStroke,
    selectedObjectProperty: Property<"source" | "observer">,
    sourceVelocityProperty: Property<Vector2>,
    observerVelocityProperty: Property<Vector2>,
    sourceMovingProperty: Property<boolean>,
    observerMovingProperty: Property<boolean>,
  ): void {
    if (!DopplerEffectHotkeyData.move.hasKeyStroke(key)) {
      return;
    }

    // Determine which object to control
    const targetVelocity =
      selectedObjectProperty.value === "source" ? sourceVelocityProperty : observerVelocityProperty;
    const isMoving = selectedObjectProperty.value === "source" ? sourceMovingProperty : observerMovingProperty;

    // Set velocity based on key
    const velocity = new Vector2(0, 0);

    // "s" is reserved for selecting the source (see handleObjectSelection),
    // so downward movement uses ArrowDown only. "w"/"a"/"d" remain as WASD aliases
    // for the non-conflicting directions.
    if (key === "arrowLeft" || key === "a") {
      velocity.x = -PHYSICS.KEYBOARD_SPEED;
    } else if (key === "arrowRight" || key === "d") {
      velocity.x = PHYSICS.KEYBOARD_SPEED;
    }

    if (key === "arrowUp" || key === "w") {
      velocity.y = PHYSICS.KEYBOARD_SPEED;
    } else if (key === "arrowDown") {
      velocity.y = -PHYSICS.KEYBOARD_SPEED;
    }

    // Apply velocity if any keys were pressed
    if (velocity.magnitude > 0) {
      targetVelocity.value = velocity;
      isMoving.value = true;
    }
  }

  /**
   * Handle one-shot action keys: stop, trail toggle, play/pause, reset, help, and microphone
   */
  private handleActions(
    key: OneKeyStroke,
    callbacks: KeyboardCallbacks,
    playProperty: Property<boolean>,
    microphoneEnabledProperty: Property<boolean>,
  ): void {
    if (DopplerEffectHotkeyData.stop.hasKeyStroke(key)) {
      callbacks.onStop();
    }
    if (DopplerEffectHotkeyData.toggleTrails.hasKeyStroke(key)) {
      callbacks.onToggleTrails();
    }
    if (DopplerEffectHotkeyData.reset.hasKeyStroke(key)) {
      callbacks.onReset();
    }
    if (DopplerEffectHotkeyData.showHelp.hasKeyStroke(key)) {
      callbacks.onShowHelp();
    }
    if (DopplerEffectHotkeyData.toggleMicrophone.hasKeyStroke(key)) {
      microphoneEnabledProperty.value = !microphoneEnabledProperty.value;
    }
    if (DopplerEffectHotkeyData.playPause.hasKeyStroke(key)) {
      playProperty.value = !playProperty.value;
    }
  }

  /**
   * Load a preset scenario from a number key; the key of the scenario already loaded restarts it
   * (setting the Property to its current value would not notify).
   */
  private handleScenarioPresets(
    key: OneKeyStroke,
    scenarioProperty: Property<Scenario>,
    callbacks: KeyboardCallbacks,
  ): void {
    if (!DopplerEffectHotkeyData.scenarios.hasKeyStroke(key)) {
      return;
    }
    const scenario = SCENARIO_BY_KEY[key];
    if (scenario === undefined) {
      return;
    }
    if (scenario === scenarioProperty.value) {
      callbacks.onRestartScenario();
    } else {
      scenarioProperty.value = scenario;
    }
  }

  /**
   * Adjust emitted frequency and sound speed, clamped to the same ranges the
   * sliders enforce so the keyboard can't drive values out of bounds.
   */
  private handleAdjustments(
    key: OneKeyStroke,
    emittedFrequencyProperty: Property<number>,
    soundSpeedProperty: Property<number>,
    frequencyRange: NumericRange,
    soundSpeedRange: NumericRange,
  ): void {
    const clamp = (value: number, range: NumericRange) => Math.max(range.min, Math.min(range.max, value));

    if (DopplerEffectHotkeyData.adjustFrequency.hasKeyStroke(key)) {
      if (key === "plus" || key === "equals") {
        emittedFrequencyProperty.value = clamp(
          roundToInterval(emittedFrequencyProperty.value + FREQUENCY_STEP.FINE, FREQUENCY_STEP.FINE),
          frequencyRange,
        );
      } else if (key === "minus" || key === "shift+minus") {
        emittedFrequencyProperty.value = clamp(
          roundToInterval(emittedFrequencyProperty.value - FREQUENCY_STEP.FINE, FREQUENCY_STEP.FINE),
          frequencyRange,
        );
      }
    }

    if (DopplerEffectHotkeyData.adjustSoundSpeed.hasKeyStroke(key)) {
      if (key === "period" || key === "shift+period") {
        soundSpeedProperty.value = clamp(soundSpeedProperty.value + PHYSICS.KEYBOARD_SOUND_SPEED_STEP, soundSpeedRange);
      } else if (key === SOUND_SPEED_DOWN_STROKE) {
        soundSpeedProperty.value = clamp(soundSpeedProperty.value - PHYSICS.KEYBOARD_SOUND_SPEED_STEP, soundSpeedRange);
      }
    }
  }
}
