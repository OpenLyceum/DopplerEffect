/**
 * StatusTextNode.ts
 *
 * Displays status text information including frequencies,
 * Doppler shift indicators, and selected object information.
 */

import {
  AlignBox,
  Bounds2,
  DerivedProperty,
  HBox,
  Node,
  PhetFont,
  type ProfileColorProperty,
  type Range,
  type ReadOnlyProperty,
  Text,
} from "scenerystack";
import { NumberDisplay } from "scenerystack/scenery-phet";
import { StringManager } from "../../../i18n/StringManager.js";

// Configuration options for the status text display
type StatusTextOptions = {
  layoutBounds: Bounds2;
  textColorProperty: ProfileColorProperty;
  blueshiftColorProperty: ProfileColorProperty;
  redshiftColorProperty: ProfileColorProperty;
  graphWidth: number;
  graphHeight: number;
  graphMargin: number;
  graphSpacing: number;
  observedFrequencyRange: Range; // every value the readout can show, in Hertz (Hz)
};

// Gap between the observed-frequency readout and the shift label (view px)
const READOUT_LABEL_SPACING = 20;
// Baseline region of the row: its bottom sits this far below the top of the layout (view px)
const ROW_BOTTOM = 25;

/**
 * Component that displays status information for the simulation
 */
export class StatusTextNode extends Node {
  private readonly observedFrequencyDisplay: NumberDisplay;
  private readonly shiftStatusText: Text;
  private readonly row: HBox;
  private readonly alignBox: AlignBox;

  // Store color references
  private readonly textColorProperty: ProfileColorProperty;
  private readonly blueshiftColorProperty: ProfileColorProperty;
  private readonly redshiftColorProperty: ProfileColorProperty;

  // String manager instance
  private readonly stringManager: StringManager = StringManager.getInstance();

  /**
   * Constructor for the StatusTextNode
   *
   * @param observedFrequencyProperty - Property for the observed frequency value
   * @param emittedFrequencyProperty - Property for the emitted frequency value
   * @param visibleValuesProperty - Property that controls visibility of values
   * @param options - Configuration options
   */
  constructor(
    observedFrequencyProperty: ReadOnlyProperty<number>,
    emittedFrequencyProperty: ReadOnlyProperty<number>,
    visibleValuesProperty: ReadOnlyProperty<boolean>,
    options: StatusTextOptions,
  ) {
    super();

    // Store color references for later use
    this.textColorProperty = options.textColorProperty;
    this.blueshiftColorProperty = options.blueshiftColorProperty;
    this.redshiftColorProperty = options.redshiftColorProperty;

    // Get strings from string manager
    const statusStringProperties = this.stringManager.getShiftStrings();

    // Create NumberDisplay for observed frequency
    this.observedFrequencyDisplay = new NumberDisplay(observedFrequencyProperty, options.observedFrequencyRange, {
      decimalPlaces: 1,
      textOptions: {
        font: new PhetFont(14),
        fill: options.textColorProperty,
      },
      visibleProperty: visibleValuesProperty,
      valuePattern: this.stringManager.getGraphStrings().observedFrequencyStringProperty,
      backgroundFill: "transparent",
      backgroundStroke: null,
      xMargin: 0,
      yMargin: 0,
    });

    // Derived property for shift status text content
    // (the strings are dependencies so a locale switch updates the text immediately)
    const shiftStatusStringProperty = new DerivedProperty(
      [
        observedFrequencyProperty,
        emittedFrequencyProperty,
        statusStringProperties.blueshiftStringProperty,
        statusStringProperties.redshiftStringProperty,
      ],
      (observed, emitted, blueshift, redshift) => {
        if (observed > emitted) {
          return blueshift;
        } else if (observed < emitted) {
          return redshift;
        } else {
          return "";
        }
      },
    );

    // Derived property for shift status text color (color props are dependencies so
    // Projector Mode switches update the fill without a frequency change).
    const shiftStatusFillProperty = new DerivedProperty(
      [
        observedFrequencyProperty,
        emittedFrequencyProperty,
        this.blueshiftColorProperty,
        this.redshiftColorProperty,
        this.textColorProperty,
      ],
      (observed, emitted, blueshift, redshift, textColor) => {
        if (observed > emitted) {
          return blueshift;
        } else if (observed < emitted) {
          return redshift;
        } else {
          return textColor;
        }
      },
    );

    this.shiftStatusText = new Text(shiftStatusStringProperty, {
      font: new PhetFont({
        size: 16,
        weight: "bold",
      }),
      fill: shiftStatusFillProperty,
      visibleProperty: visibleValuesProperty,
    });

    // Lay the readout and the label out in a row that reflows when either changes width
    // (a longer number, a runtime locale switch, or ?stringTest), centred on the layout.
    this.row = new HBox({
      children: [this.observedFrequencyDisplay, this.shiftStatusText],
      spacing: READOUT_LABEL_SPACING,
      align: "bottom",
    });
    this.alignBox = new AlignBox(this.row, {
      alignBounds: new Bounds2(options.layoutBounds.minX, 0, options.layoutBounds.maxX, ROW_BOTTOM),
      xAlign: "center",
      yAlign: "bottom",
    });
    this.addChild(this.alignBox);
  }

  /**
   * Centre the row in the free horizontal span between the controls at the top of the screen,
   * shrinking it if it would not fit (long translations, ?stringTest).
   * @param minX - left edge of the free span, view px
   * @param maxX - right edge of the free span, view px
   */
  public setHorizontalSpan(minX: number, maxX: number): void {
    const width = Math.max(0, maxX - minX);
    this.row.maxWidth = width;
    this.alignBox.alignBounds = new Bounds2(minX, 0, minX + width, ROW_BOTTOM);
  }
}
