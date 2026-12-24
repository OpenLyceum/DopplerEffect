/**
 * MoveableObjectView.ts
 *
 * A component that manages the view of a moveable object, including its trail path and velocity vector.
 */

import {
  Circle,
  type ModelViewTransform2,
  Node,
  type ProfileColorProperty,
  type Property,
  type TReadOnlyProperty,
  type Vector2,
} from "scenerystack";
import { Shape } from "scenerystack/kite";
import { AccessibleInteractiveOptions } from "scenerystack/scenery-phet";
import type { PositionHistoryPoint } from "../../model/DopplerEffectModel.js";
import { TrailPath } from "./TrailPath.js";
import { VectorDisplay } from "./VectorDisplay.js";

/** How far the object's touch and mouse areas extend past its drawn edge, view px. */
const TOUCH_AREA_DILATION = 12;
const MOUSE_AREA_DILATION = 4;

/**
 * Configuration options for the moveable object view
 */
type MoveableObjectViewOptions = {
  radius: number;
  fillColorProperty: ProfileColorProperty;
  velocityArrowColorProperty: ProfileColorProperty;
  trailColorProperty: ProfileColorProperty;
  visibleVelocityArrowProperty: Property<boolean>;
  visibleTrailsProperty: Property<boolean>;
  visibleValuesProperty: Property<boolean>;
  textColorProperty: ProfileColorProperty;
  velocityScale: number;
  trailWidth: number;
  accessibleName: TReadOnlyProperty<string>;
  accessibleHelpText: TReadOnlyProperty<string>;
};

/**
 * Component that manages the view of a moveable object
 */
export class MoveableObjectView extends Node {
  private readonly modelViewTransform: ModelViewTransform2;
  private readonly objectNode: Circle;
  private readonly velocityVector: VectorDisplay;
  private readonly trailPath: TrailPath;

  /**
   * Constructor for the MoveableObjectView
   *
   * @param modelViewTransform - Transform between model and view coordinates
   * @param options - Configuration options for the moveable object view
   */
  constructor(modelViewTransform: ModelViewTransform2, options: MoveableObjectViewOptions) {
    super();

    this.modelViewTransform = modelViewTransform;

    // Create the object node
    this.objectNode = new Circle(options.radius, {
      ...AccessibleInteractiveOptions,
      fill: options.fillColorProperty,
      cursor: "pointer",
      focusHighlight: Shape.circle(0, 0, options.radius + MOUSE_AREA_DILATION),
      accessibleName: options.accessibleName,
      accessibleHelpText: options.accessibleHelpText,
    });
    // The drawn circle is small; a larger target makes it easy to grab by touch.
    this.objectNode.touchArea = this.objectNode.localBounds.dilated(TOUCH_AREA_DILATION);
    this.objectNode.mouseArea = this.objectNode.localBounds.dilated(MOUSE_AREA_DILATION);
    this.addChild(this.objectNode);

    // Create the velocity vector display
    this.velocityVector = new VectorDisplay(this.modelViewTransform, options.velocityScale, {
      visibleProperty: options.visibleVelocityArrowProperty,
      fillColorProperty: options.velocityArrowColorProperty,
      strokeColorProperty: options.velocityArrowColorProperty,
      showVelocityValue: true,
      textColorProperty: options.textColorProperty,
      visibleValuesProperty: options.visibleValuesProperty,
    });
    this.addChild(this.velocityVector);

    // Create the trail creator
    this.trailPath = new TrailPath(this.modelViewTransform, {
      trailColorProperty: options.trailColorProperty,
      visibleProperty: options.visibleTrailsProperty,
      trailWidth: options.trailWidth,
    });
    this.addChild(this.trailPath);
  }

  /**
   * Update the object's position, velocity, and trail
   *
   * @param position - Current position of the object
   * @param velocity - Current velocity of the object
   * @param trailPoints - History of position points for the trail
   */
  public update(position: Vector2, velocity: Vector2, trailPoints?: PositionHistoryPoint[]): void {
    // Update object position
    this.objectNode.center = this.modelViewTransform.modelToViewPosition(position);

    // Update velocity vector
    this.velocityVector.updateVector(position, velocity);

    // Update trail if trail points are provided
    if (trailPoints !== undefined) {
      this.trailPath.updateTrail(trailPoints);
    }
  }

  /**
   * Get the object node for drag handling
   */
  public getObjectNode(): Circle {
    return this.objectNode;
  }
}
