/**
 * createObservedStatusStringProperty.ts
 *
 * One sentence saying what the observer hears now: that no sound has arrived yet, or the
 * observed frequency and its Doppler shift. Shared by the screen summary, the live
 * description in the play area and the "sound has arrived" response, so they always agree.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { FREQUENCY_READOUT } from "../../DopplerEffectConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { DopplerEffectModel } from "../model/DopplerEffectModel.js";

export function createObservedStatusStringProperty(
  model: Pick<DopplerEffectModel, "observedFrequencyProperty" | "dopplerShiftProperty">,
): TReadOnlyProperty<string> {
  const strings = StringManager.getInstance().getA11yStrings().sim.observedStatus;
  return new DerivedProperty(
    [
      model.observedFrequencyProperty,
      model.dopplerShiftProperty,
      strings.noSoundStringProperty,
      strings.noShiftStringProperty,
      strings.higherStringProperty,
      strings.lowerStringProperty,
    ],
    (observedFrequency, shift, noSound, noShift, higher, lower) => {
      if (shift === null) {
        return noSound;
      }
      const pattern = { none: noShift, higher, lower }[shift];
      return StringUtils.fillIn(pattern, { observed: toFixed(observedFrequency, FREQUENCY_READOUT.DECIMAL_PLACES) });
    },
  );
}
