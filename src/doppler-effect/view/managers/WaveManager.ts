/**
 * WaveManager.ts
 *
 * Manages the visualization of propagating waves in the Doppler Effect simulation.
 */

import {
  Circle,
  type ModelViewTransform2,
  type Node,
  type ProfileColorProperty,
  TinyProperty,
  type TReadOnlyProperty,
} from "scenerystack";
import DopplerEffectColors from "../../../DopplerEffectColors.js";
import { WAVE } from "../../../DopplerEffectConstants.js";
import type { Wave } from "../../model/DopplerEffectModel.js";

/**
 * Manages the visualization of sound waves
 *
 * Creates and updates the circles representing propagating sound waves
 */
export class WaveManager {
  private readonly waveLayer: Node;
  private readonly modelViewTransform: ModelViewTransform2;
  // Map to track wave nodes
  private readonly waveNodesMap: Map<Wave, Circle> = new Map();
  private readonly waveColorProperty: ProfileColorProperty;
  private readonly maxRadiusProperty: TReadOnlyProperty<number>;

  /**
   * Constructor for the WaveManager
   *
   * @param waveLayer - Node that will contain the wave visualizations
   * @param modelViewTransform - Transform to convert model coordinates to view coordinates
   * @param waveColorProperty - Color property for the wave circles
   * @param maxRadiusProperty - Radius at which fronts are retired, in meters (m); fronts fade out towards it
   */
  constructor(
    waveLayer: Node,
    modelViewTransform: ModelViewTransform2,
    waveColorProperty: ProfileColorProperty = DopplerEffectColors.waveColorProperty,
    maxRadiusProperty: TReadOnlyProperty<number> = new TinyProperty(WAVE.MAX_RADIUS),
  ) {
    this.waveLayer = waveLayer;
    this.modelViewTransform = modelViewTransform;
    // Keep the Property so new and existing waves follow Projector Mode switches.
    this.waveColorProperty = waveColorProperty;
    this.maxRadiusProperty = maxRadiusProperty;
  }

  /**
   * Add a wave node for a new wave in the model
   *
   * @param wave - The wave model object
   */
  public addWaveNode(wave: Wave): void {
    const waveNode = new Circle(0, {
      stroke: this.waveColorProperty,
      fill: null,
      lineWidth: WAVE.LINE_WIDTH,
      opacity: WAVE.INITIAL_OPACITY,
    });

    this.waveLayer.addChild(waveNode);
    this.waveNodesMap.set(wave, waveNode);

    // Initial update
    this.updateWaveNode(wave);
  }

  /**
   * Remove a wave node when removed from the model
   *
   * @param wave - The wave model object to remove
   */
  public removeWaveNode(wave: Wave): void {
    const waveNode = this.waveNodesMap.get(wave);
    if (waveNode) {
      this.waveLayer.removeChild(waveNode);
      this.waveNodesMap.delete(wave);
    }
  }

  /**
   * Clear all wave nodes
   */
  public clearWaveNodes(): void {
    for (const waveNode of this.waveNodesMap.values()) {
      this.waveLayer.removeChild(waveNode);
    }
    this.waveNodesMap.clear();
  }

  /**
   * Update visualization for a specific wave
   *
   * @param wave - The wave model object to update
   */
  public updateWaveNode(wave: Wave): void {
    const waveNode = this.waveNodesMap.get(wave);
    if (waveNode) {
      // Update position to match wave's origin (convert to view coordinates)
      waveNode.center = this.modelViewTransform.modelToViewPosition(wave.position);

      // Update radius to match wave's propagation (convert to view coordinates)
      waveNode.radius = this.modelViewTransform.modelToViewDeltaX(wave.radius);

      // Fade with distance travelled, reaching 0 when the front is retired
      const opacity = WAVE.INITIAL_OPACITY * (1 - wave.radius / this.maxRadiusProperty.value);

      // Clamp opacity between 0 and 1
      waveNode.opacity = Math.min(1, Math.max(0, opacity));
    }
  }

  /**
   * Update all wave nodes
   *
   * @param waves - Collection of wave objects
   */
  public updateWaves(waves: Iterable<Wave>): void {
    for (const wave of waves) {
      this.updateWaveNode(wave);
    }
  }
}
