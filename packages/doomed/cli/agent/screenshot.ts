import type { DoomedConfig } from "../../src";
import { loadTextMetrics } from "../../src/text";
import type { Engine } from "../../src/ui/engine";
import { Surface } from "../../src/ui/surface";
import type { Shape } from "../../src/window";

/** Draws the whole screen, also what someone would have to scroll to. */
export async function saveScreenshot(engine: Engine, { window: { width }, design }: DoomedConfig, file: string, isDark: boolean): Promise<void> {
  if (process.platform !== "darwin") throw new Error("shot only works on macOS. Use screen instead");
  const { shapesToPng } = await import("../../src/window/macos-draw");
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: await loadTextMetrics(),
    width,
    height: Infinity,
    design,
    isDark,
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  await Bun.write(file, shapesToPng(shapes, { width, height: surface.contentHeight }, surface.look.color.background));
  console.log(file);
}
