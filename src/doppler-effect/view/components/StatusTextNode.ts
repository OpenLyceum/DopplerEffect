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
  Text,
  type TReadOnlyProperty,
} from "scenerystack";
import { NumberDisplay } from "scenerystack/scenery-phet";
import { FREQUENCY_READOUT } from "../../../DopplerEffectConstants.js";
import { StringManager } from "../../../i18n/StringManager.js";
import type { DopplerShift } from "../../model/DopplerEffectModel.js";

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
  accessibleParagraph: TReadOnlyProperty<string>; // the same status as a sentence, always in the PDOM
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
   * @param dopplerShiftProperty - Shift of the sound now arriving, or null before any has arrived
   * @param visibleValuesProperty - Property that controls visibility of values
   * @param options - Configuration options
   */
  constructor(
    observedFrequencyProperty: TReadOnlyProperty<number>,
    dopplerShiftProperty: TReadOnlyProperty<DopplerShift | null>,
    visibleValuesProperty: TReadOnlyProperty<boolean>,
    options: StatusTextOptions,
  ) {
    super({ accessibleParagraph: options.accessibleParagraph });

    // Store color references for later use
    this.textColorProperty = options.textColorProperty;
    this.blueshiftColorProperty = options.blueshiftColorProperty;
    this.redshiftColorProperty = options.redshiftColorProperty;

    // Get strings from string manager
    const statusStringProperties = this.stringManager.getShiftStrings();

    // Nothing is observed until the first front arrives; the readout shows a dash for null
    const displayedFrequencyProperty = new DerivedProperty(
      [observedFrequencyProperty, dopplerShiftProperty],
      (observed, shift) => (shift === null ? null : observed),
    );

    // Create NumberDisplay for observed frequency
    this.observedFrequencyDisplay = new NumberDisplay(displayedFrequencyProperty, options.observedFrequencyRange, {
      decimalPlaces: FREQUENCY_READOUT.DECIMAL_PLACES,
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
        dopplerShiftProperty,
        statusStringProperties.blueshiftStringProperty,
        statusStringProperties.redshiftStringProperty,
        statusStringProperties.noSoundStringProperty,
      ],
      (shift, blueshift, redshift, noSound) =>
        shift === null ? noSound : { higher: blueshift, lower: redshift, none: "" }[shift],
    );

    // Derived property for shift status text color (color props are dependencies so
    // Projector Mode switches update the fill without a frequency change).
    const shiftStatusFillProperty = new DerivedProperty(
      [dopplerShiftProperty, this.blueshiftColorProperty, this.redshiftColorProperty, this.textColorProperty],
      (shift, blueshift, redshift, textColor) =>
        ({ higher: blueshift, lower: redshift, none: textColor })[shift ?? "none"],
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
