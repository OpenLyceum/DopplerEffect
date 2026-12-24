/**
 * DragHandlerManager.ts
 *
 * Manages a single drag handler for an object in the Doppler Effect simulation.
 * Dragging sets a velocity rather than writing the position 1:1 — a skill "custom
 * mapping" case wrapped in one RichDragListener for a11y:
 * - pointer: velocity proportional to the pointer's lead over the object, recomputed every
 *   frame while the pointer is down, so the object slows as it catches up with a pointer held
 *   still. Pressing an object therefore stops it; on release it keeps the velocity it has then.
 * - keyboard (object focused): arrow keys set a PHYSICS.KEYBOARD_SPEED velocity in the
 *   pressed direction that persists after release, exactly like the global arrow keys
 *   (see KeyboardHandlerManager), so both keyboard paths behave the same. The stop key works
 *   here too, even with the single-key shortcuts turned off in Preferences.
 */

import {
  DerivedProperty,
  type ModelViewTransform2,
  type Node,
  type Property,
  RichDragListener,
  type TReadOnlyProperty,
  Vector2,
} from "scenerystack";
import { HotkeyData, KeyboardListener, type Pointer } from "scenerystack/scenery";
import { PHYSICS } from "../../../DopplerEffectConstants.js";
import { DopplerEffectHotkeyData } from "../DopplerEffectHotkeyData.js";

/**
 * Manager for creating and attaching a drag handler to a simulation object
 */
export class DragHandlerManager {
  private readonly modelViewTransform: ModelViewTransform2;
  private readonly maxSpeedProperty: TReadOnlyProperty<number>;

  // The pointer holding the object, and where it pressed relative to the object's center, in the
  // coordinate frame of the node's parent (the ScreenView's own, unscaled frame)
  private heldPointer: Pointer | null = null;
  private dragOffset: Vector2 = new Vector2(0, 0);

  private richDragListener: RichDragListener | null = null;
  private followPointer: () => void = () => {
    // Replaced by attachDragHandler
  };

  /**
   * Constructor for the DragHandlerManager
   *
   * @param modelViewTransform - Transform between model and view coordinates
   * @param soundSpeedProperty - Property containing the current sound speed
   */
  constructor(modelViewTransform: ModelViewTransform2, soundSpeedProperty: TReadOnlyProperty<number>) {
    this.modelViewTransform = modelViewTransform;

    // Create derived property for max speed based on sound speed
    this.maxSpeedProperty = new DerivedProperty(
      [soundSpeedProperty],
      (soundSpeed) => soundSpeed * PHYSICS.MAX_SPEED_FACTOR,
    );
  }

  /**
   * Add a drag handler to a node
   *
   * @param targetNode - The visual node to make draggable
   * @param positionProperty - Model property for object position
   * @param velocityProperty - Model property for object velocity
   * @param movingProperty - Model property for object moving state
   * @param onSelected - Callback for when object is selected
   * @param onStop - Callback for when the stop key is pressed on the focused object
   */
  public attachDragHandler(
    targetNode: Node,
    positionProperty: Property<Vector2>,
    velocityProperty: Property<Vector2>,
    movingProperty: Property<boolean>,
    onSelected: () => void,
    onStop: () => void,
  ): void {
    const setVelocity = (desiredVelocity: Vector2): void => {
      const speed = desiredVelocity.magnitude;
      const moving = speed >= PHYSICS.MIN_VELOCITY_MAG;
      velocityProperty.value = moving
        ? desiredVelocity.withMagnitude(Math.min(speed, this.maxSpeedProperty.value))
        : new Vector2(0, 0);
      movingProperty.value = moving;
    };

    this.followPointer = () => {
      if (this.heldPointer?.point) {
        // Pointers report global coordinates, which scale with the window; the transform does not.
        const viewPoint = targetNode.globalToParentPoint(this.heldPointer.point).plus(this.dragOffset);
        const lead = this.modelViewTransform.viewToModelPosition(viewPoint).minus(positionProperty.value); // in meters (m)
        setVelocity(lead.timesScalar(PHYSICS.POSITION_TO_VELOCITY_FACTOR));
      }
    };

    // Custom mapping: drag direction → velocity (not positionProperty writes). Movement
    // is limited by the model's movement bounds, so no drag bounds are needed here.
    this.richDragListener = new RichDragListener({
      transform: this.modelViewTransform,
      dragListenerOptions: {
        targetNode: targetNode,
        allowTouchSnag: true,
        start: (event) => {
          onSelected();
          this.heldPointer = event.pointer;
          this.dragOffset = this.modelViewTransform
            .modelToViewPosition(positionProperty.value)
            .minus(targetNode.globalToParentPoint(event.pointer.point));
          this.followPointer();
        },
        drag: () => this.followPointer(),
        end: () => {
          this.heldPointer = null;
        },
      },
      keyboardDragListenerOptions: {
        start: () => {
          onSelected();
        },
        drag: (_event, listener) => {
          // Only the direction of the keyboard step matters; its speed is fixed.
          if (listener.modelDelta.magnitude > 0) {
            setVelocity(listener.modelDelta.withMagnitude(PHYSICS.KEYBOARD_SPEED));
          }
        },
      },
    });
    targetNode.addInputListener(this.richDragListener);

    // Focusing an object selects it, so the sim-wide keys act on the object that has focus.
    targetNode.addInputListener({ focus: onSelected });
    targetNode.addInputListener(
      new KeyboardListener({
        keyStringProperties: HotkeyData.combineKeyStringProperties([DopplerEffectHotkeyData.stop]),
        fire: onStop,
      }),
    );
  }

  /**
   * Follow a held pointer that is not moving. Call every frame.
   */
  public step(): void {
    this.followPointer();
  }

  /**
   * End any drag in progress, for example when a scenario moves the object elsewhere.
   */
  public interrupt(): void {
    this.richDragListener?.interrupt();
  }
}
