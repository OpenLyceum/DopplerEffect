/**
 * Keyboard and pointer input, layout and the accessibility DOM, in a real browser.
 */

import { expect, type Page, test } from "@playwright/test";
import type { Node } from "scenerystack/scenery";
import type { DopplerEffectModel } from "../../src/doppler-effect/model/DopplerEffectModel.js";

type SimulationWindow = {
  phet: {
    joist: {
      sim: {
        selectedScreenProperty: { value: { model: DopplerEffectModel; view: Node } };
        preferencesModel: { localizationModel: { localeProperty: { value: string } } };
      };
    };
  };
};

async function launch(page: Page, query = ""): Promise<void> {
  await page.goto(`/?ea${query}`);
  await expect(page.getByRole("slider", { name: "Emitted frequency" })).toBeAttached({ timeout: 60_000 });
  // SceneryStack focuses the title heading when the screen appears
  await expect(page.locator("h1")).toBeFocused();
}

/** Model values the tests compare. */
function readModel(page: Page) {
  return page.evaluate(() => {
    const model = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value.model;
    return {
      playing: model.playProperty.value,
      frequency: model.emittedFrequencyProperty.value,
      soundSpeed: model.soundSpeedProperty.value,
      microphoneEnabled: model.microphoneEnabledProperty.value,
      sourceX: model.sourcePositionProperty.value.x,
      sourceVelocity: [model.sourceVelocityProperty.value.x, model.sourceVelocityProperty.value.y],
      observerVelocity: [model.observerVelocityProperty.value.x, model.observerVelocityProperty.value.y],
      observerX: model.observerPositionProperty.value.x,
      bounds: { maxX: model.movementBoundsProperty.value.maxX },
    };
  });
}

/** Page coordinates of a view point given in model meters. */
function pagePoint(page: Page, x: number, y: number) {
  return page.evaluate(
    ([modelX, modelY]) => {
      const { view } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
      const layout = (view as unknown as { layoutBounds: { centerX: number; centerY: number } }).layoutBounds;
      const matrix = view.getUniqueTrail().getMatrix();
      const viewX = layout.centerX + modelX * 0.1;
      const viewY = layout.centerY - modelY * 0.1;
      return { x: matrix.m00() * viewX + matrix.m02(), y: matrix.m11() * viewY + matrix.m12() };
    },
    [x, y] as const,
  );
}

test("the movement keys and Space work straight after loading, without a click", async ({ page }) => {
  await launch(page);
  await page.keyboard.press("ArrowRight");
  expect((await readModel(page)).sourceVelocity).toEqual([100, 0]);
  await page.keyboard.press("w");
  expect((await readModel(page)).sourceVelocity).toEqual([0, 100]);
  await page.keyboard.press("x");
  expect((await readModel(page)).sourceVelocity).toEqual([0, 0]);
  await page.keyboard.press("Space");
  expect((await readModel(page)).playing).toBe(false);
});

test("a focused control keeps only the keys it uses", async ({ page }) => {
  await launch(page);
  const slider = page.getByRole("slider", { name: "Emitted frequency" });
  await slider.press("m");
  expect((await readModel(page)).microphoneEnabled).toBe(true);
  await slider.press("1");
  expect((await readModel(page)).sourceVelocity).toEqual([100, 0]);
  await slider.press("0");
  await slider.press("ArrowRight");
  expect((await readModel(page)).sourceVelocity).toEqual([0, 0]);

  const checkbox = page.getByRole("checkbox", { name: "Grid", exact: true });
  await checkbox.press("Space");
  await expect(checkbox).toBeChecked();
  expect((await readModel(page)).playing).toBe(true);
  await checkbox.press("m");
  expect((await readModel(page)).microphoneEnabled).toBe(false);

  // The play button toggles once, not twice
  await page.getByRole("button", { name: "Pause", exact: true }).press("Space");
  expect((await readModel(page)).playing).toBe(false);
});

test("holding a toggle key toggles once, and holding + keeps adjusting", async ({ page }) => {
  await launch(page);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down("m"); // Playwright marks every down after the first as a repeat
  }
  await page.keyboard.up("m");
  expect((await readModel(page)).microphoneEnabled).toBe(true);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down("+");
  }
  await page.keyboard.up("+");
  expect((await readModel(page)).frequency).toBeCloseTo(4.4, 9);
});

test("the sliders answer the arrow keys and show the model's value", async ({ page }) => {
  await launch(page);
  const frequency = page.getByRole("slider", { name: "Emitted frequency" });
  await frequency.press("ArrowRight");
  expect((await readModel(page)).frequency).toBeCloseTo(4.5, 9);
  await frequency.press("Shift+ArrowLeft");
  expect((await readModel(page)).frequency).toBeCloseTo(4.4, 9);
  await expect(frequency).toHaveAttribute("aria-valuetext", /4\.4/);
  await frequency.press("Home");
  expect((await readModel(page)).frequency).toBeCloseTo(0.8, 9);

  const speed = page.getByRole("slider", { name: "Speed of Sound" });
  await speed.press("ArrowRight");
  expect((await readModel(page)).soundSpeed).toBeGreaterThan(343);
});

test("H opens the Keyboard Shortcuts dialog and Escape closes it", async ({ page }) => {
  await launch(page);
  await page.keyboard.press("h");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeAttached();
  await expect(dialog.getByText("Press the X key to stop the selected object.")).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  expect((await readModel(page)).sourceVelocity).toEqual([100, 0]);
});

for (const viewport of [
  { width: 640, height: 440 },
  { width: 1600, height: 1040 },
]) {
  test(`a drag sets the same speed in a ${viewport.width} px window, and a held pointer is caught, not passed`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await launch(page);
    await page.keyboard.press("Space");
    const start = await pagePoint(page, -1000, 0);
    const end = await pagePoint(page, -500, 0);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    expect((await readModel(page)).sourceVelocity[0]).toBeCloseTo(50, 0);

    // Run on with the pointer held still: the object closes in on it and never overshoots
    const farthest = await page.evaluate(() => {
      const { model, view } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
      let max = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < 60 * 60; i++) {
        model.step(1 / 60, true);
        (view as unknown as { step: () => void }).step();
        max = Math.max(max, model.sourcePositionProperty.value.x);
      }
      return max;
    });
    expect(farthest).toBeLessThan(-495);
    expect(farthest).toBeGreaterThan(-510);
    await page.mouse.up();
  });
}

test("clicking a moving object stops it", async ({ page }) => {
  await launch(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  const { sourceX } = await readModel(page);
  const point = await pagePoint(page, sourceX, 0);
  await page.mouse.click(point.x, point.y);
  expect((await readModel(page)).sourceVelocity).toEqual([0, 0]);
});

test("focusing an object selects it, so X stops that one", async ({ page }) => {
  await launch(page);
  await page.keyboard.press("5");
  await page.getByRole("application", { name: "Observer" }).press("x");
  const model = await readModel(page);
  expect(model.observerVelocity).toEqual([0, 0]);
  expect(model.sourceVelocity).toEqual([100, 0]);
});

test("the microphone head sits on the point where fronts are detected", async ({ page }) => {
  await launch(page, "&microphoneEnabled=true");
  const offsets = () =>
    page.evaluate(() => {
      const { model, view } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
      const { microphoneNode, modelViewTransform } = view as unknown as {
        microphoneNode: Node;
        modelViewTransform: { modelToViewPosition: (p: unknown) => { x: number; y: number } };
      };
      const expected = modelViewTransform.modelToViewPosition(model.microphonePositionProperty.value);
      return [microphoneNode.translation.x - expected.x, microphoneNode.translation.y - expected.y];
    });
  expect(await offsets()).toEqual([0, 0]);
  const microphone = page.getByRole("application", { name: /Microphone/ });
  await microphone.press("ArrowUp", { delay: 200 });
  expect(await offsets()).toEqual([0, 0]);
  await page.keyboard.press("r");
  expect(await offsets()).toEqual([0, 0]);
});

/** Bounds of the laid-out controls in view coordinates. */
function readLayout(page: Page) {
  return page.evaluate(() => {
    const { model, view } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
    const parts = view as unknown as {
      controlPanel: Node;
      statusDisplayNode: Node;
      controlLayer: Node;
      visibleBoundsProperty: { value: { right: number } };
      layoutBounds: { centerX: number };
    };
    const combo = parts.controlLayer.children.find((node) => node.constructor.name.includes("ComboBox"));
    const restart = parts.controlLayer.children.find((node) => node.constructor.name.includes("RestartButton"));
    return {
      visibleRight: parts.visibleBoundsProperty.value.right,
      panelLeft: parts.controlPanel.left,
      panelRight: parts.controlPanel.right,
      comboRight: combo?.right ?? Number.NaN,
      restartLeft: restart?.left ?? Number.NaN,
      movementRight: parts.layoutBounds.centerX + model.movementBoundsProperty.value.maxX * 0.1,
    };
  });
}

test("the layout adapts to a language switch at run time", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await launch(page);
  for (const locale of ["es", "fr", "en"]) {
    await page.evaluate((value) => {
      (window as unknown as SimulationWindow).phet.joist.sim.preferencesModel.localizationModel.localeProperty.value =
        value;
    }, locale);
    await expect(async () => {
      const layout = await readLayout(page);
      expect(layout.panelRight).toBeLessThanOrEqual(layout.visibleRight);
      expect(layout.restartLeft).toBeGreaterThanOrEqual(layout.comboRight);
      expect(layout.movementRight).toBeLessThan(layout.panelLeft);
    }).toPass({ timeout: 5000 });
  }
});

test("objects stay clear of the control panel and on screen", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 700 });
  await launch(page);
  const place = () =>
    page.evaluate(() => {
      const { model } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
      model.observerPositionProperty.value = model.observerPositionProperty.value.plusXY(5000, 0);
    });
  await place();
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect.poll(async () => (await readModel(page)).observerX).toBeLessThan(3000);
  const { observerX, bounds } = await readModel(page);
  expect(observerX).toBeCloseTo(bounds.maxX, 6);
});

test("the play area holds the objects and says what the observer hears", async ({ page }) => {
  await launch(page);
  await expect(page.locator("h1")).toHaveCount(1);
  const playArea = page
    .locator("section, div")
    .filter({ has: page.getByRole("heading", { name: "Play Area" }) })
    .last();
  await expect(playArea.getByRole("application", { name: "Sound source" })).toBeAttached();
  await expect(playArea.getByRole("application", { name: "Observer" })).toBeAttached();
  await expect(playArea.getByText("No sound has reached the observer yet.", { exact: true })).toBeAttached();
  await expect(playArea.getByRole("slider")).toHaveCount(0);
  await page.keyboard.press("1");
  await page.evaluate(() => {
    const { model } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
    for (let i = 0; i < 600; i++) {
      model.step(1 / 60, true);
    }
  });
  await expect(
    playArea.getByText("Observed frequency 5.6 hertz, blueshifted to a higher pitch.", { exact: true }),
  ).toBeAttached();
});
