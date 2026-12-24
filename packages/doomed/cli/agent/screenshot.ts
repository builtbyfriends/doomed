import type { DoomedConfig } from "../../src";
import { loadTextMetrics } from "../../src/text";
import type { Engine } from "../../src/ui/engine";
import {
  buildMotionGallery,
  composeMotionXRayShapes,
  inspectTransition,
  type GalleryVariantReport,
  type MotionReport,
} from "../../src/ui/motion/inspect";
import { Surface } from "../../src/ui/surface";
import type { Shape } from "../../src/window";
import type { Session } from "./session";

export type ImageFormat = "png" | "jpeg";

export function formatOf(file: string): ImageFormat {
  return /\.jpe?g$/i.test(file) ? "jpeg" : "png";
}

/** Renders the full screen of `engine` headlessly into PNG or JPEG bytes. */
export async function renderScreenshotBytes(
  engine: Engine,
  { window: { width, height: windowHeight }, design }: DoomedConfig,
  isDark: boolean,
  format: ImageFormat = "png",
): Promise<Uint8Array> {
  if (process.platform !== "darwin") throw new Error("shot only works on macOS. Use screen or map instead");
  const { shapesToImage } = await import("../../src/window/macos/draw");
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: await loadTextMetrics(design?.fonts),
    width,
    height: Infinity,
    minHeight: windowHeight,
    design,
    isDark,
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  return shapesToImage(shapes, { width, height: Math.max(1, surface.contentHeight) }, surface.look.color.background, format);
}

/** Draws the whole screen, also what someone would have to scroll to, saving PNG or JPEG based on extension. */
export async function saveScreenshot(engine: Engine, config: DoomedConfig, file: string, isDark: boolean): Promise<void> {
  const bytes = await renderScreenshotBytes(engine, config, isDark, formatOf(file));
  await Bun.write(file, bytes);
  console.log(file);
}

/** Renders a range of ticks `[from..to]` headlessly into an animated GIF. */
export async function saveClip(
  session: Session,
  { window: { width, height: windowHeight }, design }: DoomedConfig,
  file: string,
  { from = 0, to = session.count, fps = 6, isDark = false }: { from?: number; to?: number; fps?: number; isDark?: boolean } = {},
): Promise<void> {
  if (process.platform !== "darwin") throw new Error("clip only works on macOS");
  const { framesToGif } = await import("../../src/window/macos/draw");
  const start = Math.max(0, Math.min(from, session.count));
  const end = Math.max(start, Math.min(to, session.count));
  const metrics = await loadTextMetrics(design?.fonts);
  const frames: { shapes: Shape[]; background: number }[] = [];
  let maxHeight = windowHeight;

  for (let tick = start; tick <= end; tick++) {
    const engine = session.replay(tick);
    let shapes: Shape[] = [];
    const surface = new Surface({
      metrics,
      width,
      height: Infinity,
      minHeight: windowHeight,
      design,
      isDark,
      render: () => engine.render(() => {}),
      draw: (drawn) => void (shapes = drawn),
      copy() {},
    });
    surface.draw();
    maxHeight = Math.max(maxHeight, Math.min(surface.contentHeight, windowHeight * 2));
    frames.push({ shapes, background: surface.look.color.background });
  }

  const gif = framesToGif(frames, { width, height: maxHeight }, 1 / Math.max(1, fps));
  await Bun.write(file, gif);
  console.log(`${file} (${frames.length} frames)`);
}

/** Captures a Motion X-Ray report and optional composite PNG/JPEG image for transition `step-1 -> step`. */
export async function renderMotionXRay(
  session: Session,
  config: DoomedConfig,
  options: { at?: number; isDark?: boolean; format?: ImageFormat; includeImage?: boolean } = {},
): Promise<{ report: MotionReport; image?: Uint8Array }> {
  const targetStep = Math.max(0, Math.min(options.at ?? session.count, session.count));
  const prevStep = Math.max(0, targetStep - 1);
  const prevEngine = session.replay(prevStep);
  const nextEngine = session.replay(targetStep);
  const includeImage = options.includeImage !== false && process.platform === "darwin";
  const metrics = includeImage ? await loadTextMetrics(config.design?.fonts) : undefined;
  const capture = inspectTransition(prevEngine, nextEngine, config, { isDark: options.isDark, metrics });
  let image: Uint8Array | undefined;
  if (includeImage) {
    const { shapesToImage } = await import("../../src/window/macos/draw");
    const composed = composeMotionXRayShapes(capture);
    image = shapesToImage(composed.shapes, composed.size, composed.background, options.format ?? "png");
  }
  return { report: capture.report, image };
}

/** Captures a 4-personality Motion Taste Gallery (crisp, balanced, expressive, reduced) and composite PNG/JPEG. */
export async function renderMotionGallery(
  session: Session,
  config: DoomedConfig,
  options: { at?: number; isDark?: boolean; format?: ImageFormat; includeImage?: boolean } = {},
): Promise<{ variants: GalleryVariantReport[]; image?: Uint8Array }> {
  const targetStep = Math.max(0, Math.min(options.at ?? session.count, session.count));
  const prevStep = Math.max(0, targetStep - 1);
  const prevEngine = session.replay(prevStep);
  const nextEngine = session.replay(targetStep);
  const includeImage = options.includeImage !== false && process.platform === "darwin";
  const metrics = includeImage ? await loadTextMetrics(config.design?.fonts) : undefined;
  const gallery = buildMotionGallery(prevEngine, nextEngine, config, { isDark: options.isDark, metrics });
  let image: Uint8Array | undefined;
  if (includeImage) {
    const { shapesToImage } = await import("../../src/window/macos/draw");
    image = shapesToImage(gallery.shapes, gallery.size, gallery.background, options.format ?? "png");
  }
  return { variants: gallery.variants, image };
}
