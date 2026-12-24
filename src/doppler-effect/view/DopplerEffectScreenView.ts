import {
  Bounds2,
  Circle,
  ComboBox,
  DerivedProperty,
  ModelViewTransform2,
  Multilink,
  Node,
  PhetFont,
  type ProfileColorProperty,
  Property,
  ResetAllButton,
  RestartButton,
  Text,
  TimeControlNode,
  type TReadOnlyProperty,
  Vector2,
} from "scenerystack";
import { type EmptySelfOptions, getGlobal, optionize } from "scenerystack/phet-core";
import { StringUtils } from "scenerystack/phetcommon";
import { KeyboardHelpDialog, ScreenView, type ScreenViewOptions, type Sim } from "scenerystack/sim";
import { Tandem } from "scenerystack/tandem";
import { Utterance } from "scenerystack/utterance-queue";
import {
  FLAT_RESET_ALL_BUTTON_OPTIONS,
  TIME_CONTROL_SPEED_RADIO_OPTIONS,
} from "../../common/DopplerEffectButtonOptions.js";
import DopplerEffectColors from "../../DopplerEffectColors.js";
import { SCALE } from "../../DopplerEffectConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import { type DopplerEffectModel, type DopplerShift, Scenario } from "../model/DopplerEffectModel.js";
import { ConnectingLineNode } from "./components/ConnectingLineNode.js";
// Import components directly
import { ControlPanelNode } from "./components/ControlPanelNode.js";
import { GraphDisplayNode } from "./components/GraphDisplayNode.js";
import { GridNode } from "./components/GridNode.js";
import { MicrophoneNode } from "./components/MicrophoneNode.js";
import { MoveableObjectView } from "./components/MoveableObjectView.js";
import { ScaleMarkNode } from "./components/ScaleMarkNode.js";
import { StatusTextNode } from "./components/StatusTextNode.js";
import { createObservedStatusStringProperty } from "./createObservedStatusStringProperty.js";
import { DopplerEffectScreenSummaryContent } from "./DopplerEffectScreenSummaryContent.js";
// Import managers directly
import { DragHandlerManager } from "./managers/DragHandlerManager.js";
import { KeyboardHandlerManager } from "./managers/KeyboardHandlerManager.js";
import { WaveManager } from "./managers/WaveManager.js";

// UI constants
const UI = {
  SOURCE_RADIUS: 10,
  OBSERVER_RADIUS: 10,
  GRAPH_HEIGHT: 60,
  GRAPH_WIDTH: 210,
  GRAPH_MARGIN: 20,
  GRAPH_SPACING: 22, // Room between the graphs for the lower graph's title, px
  TRAIL_WIDTH: 2,
  SCREEN_MARGIN: 10, // Inset of the controls from the visible area, px
  SELECTION_HIGHLIGHT_PADDING: 5, // Gap between the selected object and its highlight ring, px
  SCALE_MARK_LENGTH_M: 1000, // Length the scale mark represents, m
  SCALE_MARK_TOP_M: -2000, // Model y of the scale mark's top edge, m (below the play area's centre)
  SCALE_MARK_GAP: 30, // Gap between the scale mark and the Reset All button, px
  RESTART_BUTTON_RADIUS: 14, // Radius of the restart-scenario button, px
  RESTART_BUTTON_MARGIN: 4, // Margin around the restart-scenario button's icon, px
  RESTART_BUTTON_GAP: 8, // Gap between the scenario combo box and its restart button, px
} as const;

// Inset of the movement bounds from the visible area and the controls beside it, in meters (m)
const MOVEMENT_BOUNDS_INSET = 200;

/**
 * View for the Doppler Effect simulation
 *
 * This view handles all visualization aspects of the simulation, including:
 * - Converting between model coordinates (meters) and view coordinates (pixels)
 * - Rendering the source, observer, waves, and connecting line
 * - Displaying velocity vectors and waveforms
 * - Handling user input and controls
 *
 * The view uses a ModelViewTransform2 to convert between:
 * - Model space: Physical coordinates in meters (0.1 px per meter, so about ±5000 m across)
 * - View space: Screen coordinates in pixels
 */
export type DopplerEffectScreenViewOptions = ScreenViewOptions;

export class DopplerEffectScreenView extends ScreenView {
  // Model reference
  // Simulation time the waveform graphs were last repainted for (NaN forces a repaint).
  private lastGraphedTime = Number.NaN;

  private readonly model: DopplerEffectModel;

  // Model-view transform
  private readonly modelViewTransform: ModelViewTransform2;

  // Display layers
  private readonly waveLayer: Node;
  private readonly objectLayer: Node;
  private readonly controlLayer: Node;
  private readonly graphLayer: Node;

  // UI elements
  private readonly sourceView: MoveableObjectView;
  private readonly observerView: MoveableObjectView;
  private readonly microphoneNode: MicrophoneNode;
  private readonly connectingLineNode: ConnectingLineNode;
  private readonly selectionHighlightCircle: Circle;

  // Components
  private readonly graphDisplayNode: GraphDisplayNode;
  private readonly statusDisplayNode: StatusTextNode;
  private readonly controlPanel: ControlPanelNode;
  private readonly gridNode: GridNode;

  // Managers
  private readonly waveManager: WaveManager;
  private readonly sourceDragManager: DragHandlerManager;
  private readonly observerDragManager: DragHandlerManager;
  private readonly keyboardManager: KeyboardHandlerManager;

  // Visibility properties
  private readonly visibleValuesProperty: Property<boolean>;
  private readonly visibleVelocityArrowProperty: Property<boolean>;
  private readonly visibleLineOfSightProperty: Property<boolean>;
  private readonly visibleTrailsProperty: Property<boolean>;
  private readonly visibleGridProperty: Property<boolean>;

  // Selection tracking
  private readonly selectedObjectProperty: Property<"source" | "observer"> = new Property<"source" | "observer">(
    "source",
  );

  // The standard Keyboard Shortcuts dialog, created the first time H opens it
  private keyboardHelpDialog: KeyboardHelpDialog | null = null;

  // Speaks that an object was stopped
  private readonly stopUtterance = new Utterance();

  // Speaks the scenario context response (set in the constructor with the other a11y responses)
  private readonly announceScenario: (scenario: Scenario) => void;

  // Derived property for interface bounds
  private readonly interfaceBoundsProperty: TReadOnlyProperty<Bounds2>;

  /**
   * Constructor for the Doppler Effect DopplerEffectScreenView
   */
  public constructor(model: DopplerEffectModel, providedOptions?: DopplerEffectScreenViewOptions) {
    const observedStatusStringProperty = createObservedStatusStringProperty(model);

    // Call super first before accessing any instance properties
    const options = optionize<DopplerEffectScreenViewOptions, EmptySelfOptions, ScreenViewOptions>()(
      {
        // Localized, structured screen summary. Current details are derived live from the model.
        screenSummaryContent: new DopplerEffectScreenSummaryContent(model, observedStatusStringProperty),
      },
      providedOptions,
    );
    super(options);

    this.model = model;

    // Localized accessible names for the play-area and control nodes
    const a11yControls = StringManager.getInstance().getA11yStrings().sim.controls;

    // Create model-view transform - y-axis is inverted and centered on the screen
    this.modelViewTransform = ModelViewTransform2.createSinglePointScaleInvertedYMapping(
      new Vector2(0, 0),
      this.layoutBounds.center,
      SCALE.MODEL_VIEW,
    );

    // Create property values
    this.visibleValuesProperty = new Property<boolean>(false);
    this.visibleVelocityArrowProperty = new Property<boolean>(true);
    this.visibleLineOfSightProperty = new Property<boolean>(false);
    this.visibleTrailsProperty = new Property<boolean>(false);
    this.visibleGridProperty = new Property<boolean>(false);

    // Matches visibleBounds horizontally, layoutBounds vertically
    this.interfaceBoundsProperty = new DerivedProperty([this.visibleBoundsProperty], (visibleBounds) =>
      visibleBounds.withMinY(this.layoutBounds.minY).withMaxY(this.layoutBounds.maxY),
    );

    // Create display layers and add to the view in correct order (waves behind objects)
    this.waveLayer = new Node();
    this.objectLayer = new Node();
    this.controlLayer = new Node();
    this.graphLayer = new Node();

    for (const layer of [this.waveLayer, this.objectLayer, this.graphLayer, this.controlLayer]) {
      this.addChild(layer);
    }

    // Create grid node
    const modelBoundsProperty = new DerivedProperty([this.visibleBoundsProperty], (visibleBounds) => {
      return this.modelViewTransform.viewToModelBounds(visibleBounds);
    });

    this.gridNode = new GridNode(this.modelViewTransform, this.visibleGridProperty, modelBoundsProperty, {
      majorGridSize: 1000, // 1000 meters between major grid lines
      minorLinesPerMajorLine: 4, // 4 minor lines between each major line
    });

    // Add grid to the scene - behind the waves
    this.insertChild(0, this.gridNode);

    // common options for both source and observer
    const commonMoveableObjectViewOptions = {
      visibleVelocityArrowProperty: this.visibleVelocityArrowProperty,
      visibleTrailsProperty: this.visibleTrailsProperty,
      visibleValuesProperty: this.visibleValuesProperty,
      textColorProperty: DopplerEffectColors.textColorProperty,
      accessibleHelpText: a11yControls.objectHelpStringProperty,
      velocityScale: SCALE.VELOCITY_VECTOR,
      trailWidth: UI.TRAIL_WIDTH,
    };

    // Create source and observer views
    this.sourceView = new MoveableObjectView(this.modelViewTransform, {
      ...commonMoveableObjectViewOptions,
      radius: UI.SOURCE_RADIUS,
      fillColorProperty: DopplerEffectColors.sourceColorProperty,
      velocityArrowColorProperty: DopplerEffectColors.sourceVelocityArrowColorProperty,
      trailColorProperty: DopplerEffectColors.sourceColorProperty,
      accessibleName: a11yControls.soundSourceStringProperty,
    });

    this.observerView = new MoveableObjectView(this.modelViewTransform, {
      ...commonMoveableObjectViewOptions,
      radius: UI.OBSERVER_RADIUS,
      fillColorProperty: DopplerEffectColors.observerColorProperty,
      velocityArrowColorProperty: DopplerEffectColors.observerVelocityArrowColorProperty,
      trailColorProperty: DopplerEffectColors.observerColorProperty,
      accessibleName: a11yControls.observerStringProperty,
    });

    // Create connecting line using the new ConnectingLineNode class
    this.connectingLineNode = new ConnectingLineNode(
      this.modelViewTransform,
      this.model.sourcePositionProperty,
      this.model.observerPositionProperty,
      this.visibleValuesProperty,
      this.visibleLineOfSightProperty,
      this.model.sourceObserverDistanceProperty,
    );

    // Create selection highlight
    this.selectionHighlightCircle = new Circle(UI.SOURCE_RADIUS + UI.SELECTION_HIGHLIGHT_PADDING, {
      stroke: DopplerEffectColors.selectionColorProperty,
      lineWidth: 2,
      // Make purely visual elements non-accessible
      tagName: null,
    });

    // Add objects to object layer
    this.objectLayer.addChild(this.connectingLineNode);
    this.objectLayer.addChild(this.selectionHighlightCircle);
    this.objectLayer.addChild(this.sourceView);
    this.objectLayer.addChild(this.observerView);

    // Create microphone node
    this.microphoneNode = new MicrophoneNode(
      this.modelViewTransform,
      this.model.microphonePositionProperty,
      this.model.wavesDetectedEmitter,
      // The microphone stays in the same region as the source and observer, clear of the controls
      this.model.movementBoundsProperty,
    );
    this.objectLayer.addChild(this.microphoneNode);

    // Initialize managers
    this.waveManager = new WaveManager(
      this.waveLayer,
      this.modelViewTransform,
      DopplerEffectColors.waveColorProperty,
      this.model.waveMaxRadiusProperty,
    );

    this.sourceDragManager = new DragHandlerManager(this.modelViewTransform, this.model.soundSpeedProperty);
    this.observerDragManager = new DragHandlerManager(this.modelViewTransform, this.model.soundSpeedProperty);

    this.keyboardManager = new KeyboardHandlerManager();

    // Create graph display component
    this.graphDisplayNode = new GraphDisplayNode({
      layoutBounds: this.layoutBounds,
      graphHeight: UI.GRAPH_HEIGHT,
      graphWidth: UI.GRAPH_WIDTH,
      graphMargin: UI.GRAPH_MARGIN,
      graphSpacing: UI.GRAPH_SPACING,
    });
    this.graphLayer.addChild(this.graphDisplayNode);

    // Create status text display
    this.statusDisplayNode = new StatusTextNode(
      this.model.observedFrequencyProperty,
      this.model.dopplerShiftProperty,
      this.visibleValuesProperty,
      {
        layoutBounds: this.layoutBounds,
        textColorProperty: DopplerEffectColors.textColorProperty,
        blueshiftColorProperty: DopplerEffectColors.blueshiftColorProperty,
        redshiftColorProperty: DopplerEffectColors.redshiftColorProperty,
        graphWidth: UI.GRAPH_WIDTH,
        graphHeight: UI.GRAPH_HEIGHT,
        graphMargin: UI.GRAPH_MARGIN,
        graphSpacing: UI.GRAPH_SPACING,
        observedFrequencyRange: this.model.observedFrequencyRange,
        accessibleParagraph: observedStatusStringProperty,
      },
    );
    this.controlLayer.addChild(this.statusDisplayNode);

    // Create control panel
    this.controlPanel = new ControlPanelNode(
      this.visibleValuesProperty,
      this.visibleVelocityArrowProperty,
      this.visibleLineOfSightProperty,
      this.visibleTrailsProperty,
      this.visibleGridProperty,
      this.model.microphoneEnabledProperty,
      this.model.soundSpeedProperty,
      this.model.emittedFrequencyProperty,
      this.model.soundSpeedRange,
      this.model.frequencyRange,
      {
        graphRight: this.graphDisplayNode.graphRight,
        graphBottom: this.graphDisplayNode.observedGraphBottom,
      },
    );
    this.controlLayer.addChild(this.controlPanel);

    // Create scenario items for the combo box
    const scenarioItems = this.createScenarioItems(DopplerEffectColors.controlSurfaceTextColorProperty);

    const listParentNode = new Node();

    // A light control surface in both color profiles: the button's arrow is always black, and
    // ComboBox has no option to recolor it.
    const scenarioComboBoxNode = new ComboBox(model.scenarioProperty, scenarioItems, listParentNode, {
      buttonFill: DopplerEffectColors.controlSurfaceColorProperty,
      listFill: DopplerEffectColors.controlSurfaceColorProperty,
      buttonStroke: DopplerEffectColors.controlSurfaceTextColorProperty,
      listStroke: DopplerEffectColors.controlSurfaceTextColorProperty,
      highlightFill: DopplerEffectColors.highlightColorProperty,
    });
    scenarioComboBoxNode.setAccessibleName(a11yControls.scenarioSelectorStringProperty);

    // Choosing the scenario already shown in the combo box does nothing (the Property does not
    // change), so this button starts the current scenario over.
    const restartScenarioButton = new RestartButton({
      radius: UI.RESTART_BUTTON_RADIUS,
      xMargin: UI.RESTART_BUTTON_MARGIN,
      yMargin: UI.RESTART_BUTTON_MARGIN,
      listener: () => this.restartScenario(),
      accessibleName: a11yControls.restartScenarioStringProperty,
    });

    // Add to control layer
    this.controlLayer.addChild(scenarioComboBoxNode);
    this.controlLayer.addChild(restartScenarioButton);
    this.controlLayer.addChild(listParentNode);
    // Setup reset all button
    const resetAllButtonNode = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      listener: () => this.resetAll(),
    });
    resetAllButtonNode.setAccessibleName(a11yControls.resetSimulationStringProperty);
    this.controlLayer.addChild(resetAllButtonNode);

    // Create scale mark node to show model-to-view scale
    const scaleMarkNode = new ScaleMarkNode(this.modelViewTransform, this.visibleValuesProperty, {
      scaleModelLength: UI.SCALE_MARK_LENGTH_M,
    });

    // Position the scale mark
    scaleMarkNode.top = this.modelViewTransform.modelToViewY(UI.SCALE_MARK_TOP_M);
    this.controlLayer.addChild(scaleMarkNode);

    // Add time control node
    const timeControlNode = new TimeControlNode(this.model.playProperty, {
      ...TIME_CONTROL_SPEED_RADIO_OPTIONS,
      tagName: "div",
      timeSpeedProperty: this.model.timeSpeedProperty,
      playPauseStepButtonOptions: {
        includeStepBackwardButton: true,
        playPauseButtonOptions: {
          startPlayingAccessibleName: a11yControls.playPauseStartStringProperty,
          endPlayingAccessibleName: a11yControls.playPauseEndStringProperty,
        },
        stepBackwardButtonOptions: {
          listener: () => {
            this.model.step(-1 / 60, true);
          },
          accessibleName: a11yControls.stepBackwardStringProperty,
        },
        stepForwardButtonOptions: {
          listener: () => {
            this.model.step(1 / 60, true);
          },
          accessibleName: a11yControls.stepForwardStringProperty,
        },
      },
    });
    timeControlNode.setAccessibleName(a11yControls.simulationSpeedStringProperty);
    this.controlLayer.addChild(timeControlNode);

    // Setup keyboard handlers
    this.keyboardManager.attachKeyboardHandlers(
      this,
      this.model.singleKeyShortcutsEnabledProperty,
      {
        onSourceSelected: () => this.updateSelectionHighlight(),
        onObserverSelected: () => this.updateSelectionHighlight(),
        onToggleTrails: () => {
          this.visibleTrailsProperty.value = !this.visibleTrailsProperty.value;
        },
        onStop: () => this.stopObject(this.selectedObjectProperty.value),
        onShowHelp: () => this.showKeyboardHelp(),
        onReset: () => this.resetAll(),
        onRestartScenario: () => this.restartScenario(),
      },
      this.model.playProperty,
      this.model.sourceVelocityProperty,
      this.model.observerVelocityProperty,
      this.model.sourceMovingProperty,
      this.model.observerMovingProperty,
      this.model.emittedFrequencyProperty,
      this.model.soundSpeedProperty,
      this.model.frequencyRange,
      this.model.soundSpeedRange,
      this.model.microphoneEnabledProperty,
      this.selectedObjectProperty,
      this.model.scenarioProperty,
    );

    // Setup drag handlers
    this.sourceDragManager.attachDragHandler(
      this.sourceView.getObjectNode(),
      this.model.sourcePositionProperty,
      this.model.sourceVelocityProperty,
      this.model.sourceMovingProperty,
      () => {
        this.selectedObjectProperty.value = "source";
        this.updateSelectionHighlight();
      },
      () => this.stopObject("source"),
    );

    this.observerDragManager.attachDragHandler(
      this.observerView.getObjectNode(),
      this.model.observerPositionProperty,
      this.model.observerVelocityProperty,
      this.model.observerMovingProperty,
      () => {
        this.selectedObjectProperty.value = "observer";
        this.updateSelectionHighlight();
      },
      () => this.stopObject("observer"),
    );

    // Setup model listeners
    this.addModelListeners();

    // Initial view update
    this.updateView();

    // Update microphone visibility based on enabled property
    this.microphoneNode.visible = this.model.microphoneEnabledProperty.value;
    this.model.microphoneEnabledProperty.lazyLink(() => {
      this.microphoneNode.visible = this.model.microphoneEnabledProperty.value;
    });

    // Lay out the controls again when the window changes, and when a runtime language switch
    // changes the width of the scenario combo box or the control panel.
    const layoutControls = (interfaceBounds: Bounds2) => {
      resetAllButtonNode.right = interfaceBounds.right - UI.SCREEN_MARGIN;
      resetAllButtonNode.bottom = interfaceBounds.bottom - UI.SCREEN_MARGIN;
      this.graphLayer.right = interfaceBounds.right - UI.SCREEN_MARGIN;
      this.graphLayer.top = interfaceBounds.top + UI.SCREEN_MARGIN;
      this.controlPanel.right = interfaceBounds.right - UI.SCREEN_MARGIN;
      this.controlPanel.top = this.graphLayer.bottom + UI.SCREEN_MARGIN;
      timeControlNode.centerX = interfaceBounds.centerX;
      timeControlNode.bottom = interfaceBounds.bottom - UI.SCREEN_MARGIN;
      scenarioComboBoxNode.left = interfaceBounds.minX + UI.SCREEN_MARGIN;
      scenarioComboBoxNode.top = interfaceBounds.top + UI.SCREEN_MARGIN;
      restartScenarioButton.left = scenarioComboBoxNode.right + UI.RESTART_BUTTON_GAP;
      restartScenarioButton.centerY = scenarioComboBoxNode.centerY;
      this.statusDisplayNode.setHorizontalSpan(
        restartScenarioButton.right + UI.SCREEN_MARGIN,
        this.graphLayer.left - UI.SCREEN_MARGIN,
      );
      scaleMarkNode.right = resetAllButtonNode.left - UI.SCALE_MARK_GAP;

      // Moving objects stop at the edge of the visible area, and short of the graphs and the
      // control panel on the right and the combo box row at the top, which would hide them.
      const inset = modelBoundsProperty.value.eroded(MOVEMENT_BOUNDS_INSET);
      const rightLimit =
        this.modelViewTransform.viewToModelX(Math.min(this.graphLayer.left, this.controlPanel.left)) -
        MOVEMENT_BOUNDS_INSET;
      const topLimit = this.modelViewTransform.viewToModelY(scenarioComboBoxNode.bottom) - MOVEMENT_BOUNDS_INSET;
      this.model.movementBoundsProperty.value = new Bounds2(
        inset.minX,
        inset.minY,
        Math.min(inset.maxX, rightLimit),
        Math.min(inset.maxY, topLimit),
      );
    };
    Multilink.multilink(
      [this.interfaceBoundsProperty, scenarioComboBoxNode.localBoundsProperty, this.controlPanel.localBoundsProperty],
      layoutControls,
    );

    // ── Accessibility: keyboard / reading traversal order ───────────────────────
    // Make Tab/reading order deterministic without changing visual z-order: the draggable
    // objects and the live description of what the observer hears under the "Play Area" heading,
    // and the controls, with Reset All last, under "Control Area".
    this.pdomPlayAreaNode.pdomOrder = [this.sourceView, this.observerView, this.microphoneNode, this.statusDisplayNode];
    this.pdomControlAreaNode.pdomOrder = [
      this.controlPanel,
      scenarioComboBoxNode,
      restartScenarioButton,
      listParentNode,
      timeControlNode,
      resetAllButtonNode,
    ];

    // ── Accessibility: context responses ──────────────────────────────────────
    const a11yResponses = StringManager.getInstance().getA11yStrings().sim.responses;
    const scenarioUtterance = new Utterance();
    const onScenarioChange = (scenario: Scenario) => {
      scenarioUtterance.alert = StringUtils.fillIn(a11yResponses.scenarioChangedStringProperty.value, {
        scenario: scenario.displayNameProperty.value,
      });
      this.addAccessibleContextResponse(scenarioUtterance);
    };
    this.model.scenarioProperty.lazyLink(onScenarioChange);

    // The observed frequency is announced when there is one: as the first front arrives.
    const soundArrivedUtterance = new Utterance();
    const onShiftChange = (shift: DopplerShift | null, previousShift: DopplerShift | null | undefined) => {
      if (shift !== null && previousShift === null) {
        soundArrivedUtterance.alert = StringUtils.fillIn(a11yResponses.soundArrivedStringProperty.value, {
          observedStatus: observedStatusStringProperty.value,
        });
        this.addAccessibleContextResponse(soundArrivedUtterance);
      }
    };
    this.model.dopplerShiftProperty.lazyLink(onShiftChange);

    // A scenario puts the objects back at their starting points, so a drag must not carry on.
    this.model.scenarioProperty.lazyLink(() => {
      this.sourceDragManager.interrupt();
      this.observerDragManager.interrupt();
    });
    this.announceScenario = onScenarioChange;

    const playUtterance = new Utterance();
    const onPlayChange = (isPlaying: boolean) => {
      playUtterance.alert = isPlaying
        ? a11yResponses.simulationPlayingStringProperty.value
        : a11yResponses.simulationPausedStringProperty.value;
      this.addAccessibleContextResponse(playUtterance);
    };
    this.model.playProperty.lazyLink(onPlayChange);

    const selectionUtterance = new Utterance();
    const onSelectionChange = (selected: "source" | "observer") => {
      selectionUtterance.alert =
        selected === "source"
          ? a11yResponses.sourceSelectedStringProperty.value
          : a11yResponses.observerSelectedStringProperty.value;
      this.addAccessibleContextResponse(selectionUtterance);
    };
    this.selectedObjectProperty.lazyLink(onSelectionChange);

    const microphoneUtterance = new Utterance();
    const onMicrophoneChange = (enabled: boolean) => {
      microphoneUtterance.alert = enabled
        ? a11yResponses.microphoneEnabledStringProperty.value
        : a11yResponses.microphoneDisabledStringProperty.value;
      this.addAccessibleContextResponse(microphoneUtterance);
    };
    this.model.microphoneEnabledProperty.lazyLink(onMicrophoneChange);

    this.addDisposable({
      dispose: () => {
        this.model.scenarioProperty.unlink(onScenarioChange);
        this.model.dopplerShiftProperty.unlink(onShiftChange);
        this.model.playProperty.unlink(onPlayChange);
        this.selectedObjectProperty.unlink(onSelectionChange);
        this.model.microphoneEnabledProperty.unlink(onMicrophoneChange);
      },
    });
  }

  /**
   * Reset All: stop any ongoing interaction, then reset the model and this view.
   */
  private resetAll(): void {
    this.interruptSubtreeInput();
    this.model.reset();
    this.reset();
  }

  /**
   * Start the current scenario over and announce it, as choosing it in the combo box would.
   */
  private restartScenario(): void {
    this.interruptSubtreeInput();
    this.model.restartScenario();
    this.announceScenario(this.model.scenarioProperty.value);
  }

  /**
   * Stop one object where it is and announce it. Does nothing if it is already at rest.
   */
  private stopObject(selected: "source" | "observer"): void {
    const isSource = selected === "source";
    const movingProperty = isSource ? this.model.sourceMovingProperty : this.model.observerMovingProperty;
    if (!movingProperty.value) {
      return;
    }
    (isSource ? this.model.sourceVelocityProperty : this.model.observerVelocityProperty).value = new Vector2(0, 0);
    movingProperty.value = false;

    const responses = StringManager.getInstance().getA11yStrings().sim.responses;
    this.stopUtterance.alert = (
      isSource ? responses.sourceStoppedStringProperty : responses.observerStoppedStringProperty
    ).value;
    this.addAccessibleContextResponse(this.stopUtterance);
  }

  /**
   * Open the same Keyboard Shortcuts dialog as the navigation bar's help button.
   */
  private showKeyboardHelp(): void {
    if (this.keyboardHelpDialog === null) {
      const sim: Sim = getGlobal("phet.joist.sim");
      this.keyboardHelpDialog = new KeyboardHelpDialog(sim.screens, sim.selectedScreenProperty, {
        tandem: Tandem.OPT_OUT,
      });
    }
    this.keyboardHelpDialog.show();
  }

  /**
   * Reset the view to initial state
   */
  public reset(): void {
    // Reset selected object
    this.selectedObjectProperty.reset();

    // Reset property values
    this.visibleValuesProperty.reset();
    this.visibleVelocityArrowProperty.reset();
    this.visibleLineOfSightProperty.reset();
    this.visibleTrailsProperty.reset();
    this.visibleGridProperty.reset();

    // Reset components
    this.waveManager.clearWaveNodes();
    this.graphDisplayNode.reset();
    this.lastGraphedTime = Number.NaN;

    // Update microphone visibility
    this.microphoneNode.visible = this.model.microphoneEnabledProperty.value;

    // Update view to match model
    this.updateView();
  }

  /**
   * Main step function called each frame
   */
  public override step(): void {
    // A held pointer keeps steering its object even while the pointer is still
    this.sourceDragManager.step();
    this.observerDragManager.step();

    // Update view to match model
    this.updateView();

    // Repaint the graphs once per change of simulation time (including a step button press
    // while paused), after the model step has filled in that time's waveform samples.
    const time = this.model.simulationTimeProperty.value;
    if (time !== this.lastGraphedTime) {
      this.lastGraphedTime = time;
      this.graphDisplayNode.updateWaveforms(this.model.emittedWaveformData, this.model.observedWaveformData);
    }
  }

  /**
   * Add model listeners
   */
  private addModelListeners(): void {
    // Per-frame rendering is driven by step() (called every animation frame by the
    // framework), so positions, velocities and trails are repainted there. Linking
    // updateView() to each of the position/velocity properties as well would repaint
    // the whole scene several extra times per simulation step for no visible benefit.

    // Listen for changes to wave collection
    this.model.waves.addItemAddedListener((wave) => {
      this.waveManager.addWaveNode(wave);
    });

    this.model.waves.addItemRemovedListener((wave) => {
      this.waveManager.removeWaveNode(wave);
    });

    // The waveform graphs repaint in step(), after the model has updated the waveform
    // data. Repainting on simulationTimeProperty would run mid-step, before
    // updateWaveforms(), and leave every graph one sample behind.

    // Note: the click sound on wave detection is played by MicrophoneNode, which owns
    // the microphone's detection feedback. Playing it here as well would double the click.
  }

  /**
   * Update the view
   */
  private updateView(): void {
    // Update object positions and velocities and trails
    this.sourceView.update(
      this.model.sourcePositionProperty.value,
      this.model.sourceVelocityProperty.value,
      this.model.sourceTrail,
    );
    this.observerView.update(
      this.model.observerPositionProperty.value,
      this.model.observerVelocityProperty.value,
      this.model.observerTrail,
    );

    // Update selection highlight
    this.updateSelectionHighlight();

    // Update waves
    this.waveManager.updateWaves(this.model.waves);
  }

  /**
   * Update the selection highlight position and size
   */
  private updateSelectionHighlight(): void {
    if (this.selectedObjectProperty.value === "source") {
      this.selectionHighlightCircle.radius = UI.SOURCE_RADIUS + UI.SELECTION_HIGHLIGHT_PADDING;
      this.selectionHighlightCircle.center = this.modelViewTransform.modelToViewPosition(
        this.model.sourcePositionProperty.value,
      );
    } else {
      this.selectionHighlightCircle.radius = UI.OBSERVER_RADIUS + UI.SELECTION_HIGHLIGHT_PADDING;
      this.selectionHighlightCircle.center = this.modelViewTransform.modelToViewPosition(
        this.model.observerPositionProperty.value,
      );
    }
  }

  /**
   * Create scenario items for the combo box
   * @param textColorProperty - The color property for the scenario text
   * @returns Array of scenario items for the combo box
   */
  private createScenarioItems(textColorProperty: ProfileColorProperty): { value: Scenario; createNode: () => Text }[] {
    // Generate items by iterating through the scenario enumeration
    // Use the displayNameProperty from each Scenario instance
    return Scenario.enumeration.values.map((scenario) => ({
      value: scenario,
      createNode: () =>
        new Text(scenario.displayNameProperty, {
          font: new PhetFont(14),
          fill: textColorProperty,
        }),
    }));
  }
}
