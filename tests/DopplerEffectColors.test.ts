import { Color } from "scenerystack/scenery";
import { describe, expect, it } from "vitest";
import DopplerEffectColors from "../src/DopplerEffectColors.js";

/** WCAG 2 relative luminance. */
function luminance(color: Color): number {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Color, b: Color): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe.each(["default", "projector"])("%s profile", (profile) => {
  const onBackground = [
    "sourceColorProperty",
    "observerColorProperty",
    "sourceVelocityArrowColorProperty",
    "observerVelocityArrowColorProperty",
    "selectionColorProperty",
    "microphoneDetectionRingColorProperty",
  ] as const;

  const colorOf = (name: keyof typeof DopplerEffectColors): Color => {
    const color = DopplerEffectColors[name].colorProfileMap[profile];
    if (color === undefined) {
      throw new Error(`${name} has no ${profile} color`);
    }
    return Color.toColor(color);
  };

  it.each(onBackground)("%s stands out from the background", (name) => {
    expect(contrast(colorOf(name), colorOf("backgroundColorProperty"))).toBeGreaterThanOrEqual(3);
  });

  it.each(["sourceColorProperty", "observerColorProperty"] as const)("%s stands out on the graphs", (name) => {
    expect(contrast(colorOf(name), colorOf("graphBackgroundColorProperty"))).toBeGreaterThanOrEqual(3);
  });
});
