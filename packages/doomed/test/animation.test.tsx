import { describe, expect, test } from "bun:test";
import { app, Choice, feature, flag, lerpColor, Press, Stack, stepSpring, Surface, Text, text } from "../src";
import { Engine } from "@doomed/ui/engine";
import { Surface as UiSurface } from "@doomed/ui/surface";
import type { Box, Line, Shape, TextLine } from "@doomed/window";

const metrics = {
  width: (s: string, size: number) => s.length * size * 0.55,
  widthBefore: (s: string, index: number, size: number) => index * size * 0.55,
  height: (size: number) => size * 1.15,
  ascent: (size: number) => size * 0.85,
};

describe("Closed-form analytical springs & OKLab color lerp", () => {
  test("stepSpring is unconditionally stable across arbitrary dt including huge background wakeups", () => {
    // 120 Hz step vs 500ms background stall — neither diverges or NaNs
    const fine = stepSpring(0, 0, 100, 8.33, 400, 28);
    expect(fine.value).toBeGreaterThan(0);
    expect(fine.value).toBeLessThan(100);
    expect(fine.velocity).toBeGreaterThan(0);
    expect(fine.done).toBe(false);

    const stall = stepSpring(0, 0, 100, 2000, 400, 28);
    expect(stall.value).toBe(100);
    expect(stall.velocity).toBe(0);
    expect(stall.done).toBe(true);

    // Mid-flight velocity-preserving reversal never jumps discontinuously
    const mid = stepSpring(0, 0, 100, 40, 400, 28);
    const reversed = stepSpring(mid.value, mid.velocity, 0, 8.33, 400, 28);
    expect(Number.isFinite(reversed.value)).toBe(true);
    expect(Math.abs(reversed.value - mid.value)).toBeLessThan(30);
  });

  test("lerpColor interpolates in perceptual OKLab without muddy sRGB midpoints", () => {
    expect(lerpColor(0x2563eb, 0xf59e0b, 0)).toBe(0x2563eb);
    expect(lerpColor(0x2563eb, 0xf59e0b, 1)).toBe(0xf59e0b);
    const mid = lerpColor(0x2563eb, 0xf59e0b, 0.5);
    const r = (mid >> 16) & 0xff;
    const g = (mid >> 8) & 0xff;
    const b = mid & 0xff;
    // OKLab midpoint between blue and amber retains much higher perceived lightness than naive sRGB mix
    expect(r + g + b).toBeGreaterThan(360);
  });
});

describe("Post-layout inertialized spring compositor in Surface", () => {
  test("glides keyed motion elements across layout positions, creates inert exit ghosts, and auto-sleeps on settle", () => {
    let clock = 0;
    let lastShapes: Shape[] = [];
    const animatingChanges: boolean[] = [];

    const Demo = feature("demo", {
      state: {
        moved: flag(false),
        showBanner: flag(false),
        tab: text("cards"),
      },
      actions: {
        toggleMove: { run: (s) => void (s.moved = !s.moved) },
        toggleBanner: { run: (s) => void (s.showBanner = !s.showBanner) },
        setTab: { input: { tab: text() }, run: (s, { tab }) => void (s.tab = tab) },
      },
      view(state, actions) {
        return (
          <Stack gap="sm">
            <Choice
              label="Mode"
              value={state.tab}
              options={["cards", "pull requests"]}
              onChange={(tab) => actions.setTab({ tab })}
            />
            {state.showBanner && (
              <Surface key="banner" motion="spatial" color="info">
                <Text>New notification</Text>
              </Surface>
            )}
            {!state.moved && (
              <Surface key="card-14" motion="spatial">
                <Text>LP-14</Text>
              </Surface>
            )}
            <Surface color="surfaceLow">
              <Text>Spacer</Text>
            </Surface>
            {state.moved && (
              <Surface key="card-14" motion="spatial">
                <Text>LP-14</Text>
              </Surface>
            )}
            <Press label="Move" onPress={() => actions.toggleMove()} />
          </Stack>
        );
      },
    });

    const demoApp = app({ title: "Anim Demo", features: [Demo], view: () => <Demo /> });
    const engine = new Engine(demoApp);
    const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: clock, seed: 1 });
    const surface = new UiSurface({
      metrics,
      width: 600,
      height: 500,
      animate: true,
      now: () => clock,
      onAnimating: (active) => animatingChanges.push(active),
      render: () => engine.render(act),
      draw: (shapes) => void (lastShapes = shapes),
      copy() {},
    });

    // 1. Initial frame settles immediately (0% idle CPU)
    surface.draw();
    expect(surface.animating).toBe(false);
    const findLp14 = () => lastShapes.find((s): s is TextLine => "text" in s && s.text === "LP-14");
    const yStart = findLp14()!.y;

    // 2. Move LP-14 across Spacer -> starts spatial spring glide (intermediate y strictly between start and target!)
    act("demo.toggleMove", {});
    surface.draw();
    expect(surface.animating).toBe(true);
    expect(animatingChanges.at(-1)).toBe(true);
    const yAtStartOfMove = findLp14()!.y;
    expect(Math.abs(yAtStartOfMove - yStart)).toBeLessThan(1);

    clock += 48;
    surface.stepAnimations(clock);
    const yMid = findLp14()!.y;
    expect(yMid).toBeGreaterThan(yStart + 5);

    // Advance until settled -> reaches final position and auto-sleeps!
    for (let i = 0; i < 40 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
    }
    expect(surface.animating).toBe(false);
    expect(animatingChanges.at(-1)).toBe(false);
    const yEnd = findLp14()!.y;
    expect(yEnd).toBeGreaterThan(yMid);

    // 3. Enter & non-interactive Exit ghost for Banner
    act("demo.toggleBanner", {});
    surface.draw();
    expect(surface.animating).toBe(true);
    const findBanner = () => lastShapes.find((s): s is TextLine => "text" in s && s.text === "New notification");
    expect(findBanner()!.alpha).toBe(0);

    for (let i = 0; i < 30 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
    }
    expect(surface.animating).toBe(false);
    expect(findBanner()!.alpha ?? 1).toBe(1);

    // Unmount Banner -> spawns fading ghost in shapes, while a11y immediately removes it (inert!)
    act("demo.toggleBanner", {});
    surface.draw();
    expect(surface.animating).toBe(true);
    expect(surface.a11y.some((n) => n.label.includes("New notification"))).toBe(false);
    clock += 24;
    surface.stepAnimations(clock);
    const fadingGhost = findBanner();
    expect(fadingGhost).toBeDefined();
    expect(fadingGhost!.alpha!).toBeGreaterThan(0);
    expect(fadingGhost!.alpha!).toBeLessThan(1);

    for (let i = 0; i < 30 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
    }
    expect(surface.animating).toBe(false);
    expect(findBanner()).toBeUndefined();

    // 4. Choice pill glides smoothly when switching selected option
    const findChoicePill = () =>
      lastShapes.find((s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.color === surface.look.color.raised);
    const pillBefore = findChoicePill()!.x;
    act("demo.setTab", { tab: "pull requests" });
    surface.draw();
    expect(surface.animating).toBe(true);
    clock += 40;
    surface.stepAnimations(clock);
    const pillMid = findChoicePill()!.x;
    expect(pillMid).toBeGreaterThan(pillBefore);
    for (let i = 0; i < 40 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
    }
    expect(findChoicePill()!.x).toBeGreaterThan(pillMid);
  });

  test("the glow of a focused control follows its box while the box slides and changes color", () => {
    let clock = 0;
    let shapes: Shape[] = [];
    const Demo = feature("glow", {
      state: { tab: text("a") },
      actions: { setTab: { input: { tab: text() }, run: (s, { tab }) => void (s.tab = tab) } },
      view: (state, actions) => (
        <Stack align="start">
          <Choice
            label="Tabs"
            value={state.tab}
            options={[
              { value: "a", label: "A" },
              { value: "b", label: "Pull requests" },
            ]}
            onChange={(tab) => actions.setTab({ tab })}
          />
          <Press label="Save" onPress={() => {}} />
        </Stack>
      ),
    });
    const engine = new Engine(app({ title: "Glow", features: [Demo], view: () => <Demo /> }));
    const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: clock, seed: 1 });
    const surface = new UiSurface({
      metrics,
      width: 600,
      height: 500,
      animate: true,
      design: { controls: { focusRing: { glow: 6 } } },
      now: () => clock,
      onAnimating() {},
      render: () => engine.render(act),
      draw: (drawn) => void (shapes = drawn),
      copy() {},
    });
    const press = (key: "Tab" | "ArrowRight") => {
      surface.handle({ type: "key", key, text: "", shift: false, option: false, command: false });
      surface.draw();
    };
    const isPlainBox = (shape: Shape): shape is Box => "color" in shape && !("text" in shape) && !("points" in shape) && !("batch" in shape) && !("image" in shape);
    const glowOf = () => shapes.filter((shape): shape is Line => "points" in shape);
    const pill = () => shapes.filter(isPlainBox).find((shape) => shape.color === surface.look.color.raised)!;

    surface.draw();
    press("Tab");
    const isAround = () => {
      const [box, line] = [pill(), glowOf()[0]!];
      expect(line.x - box.x).toBeCloseTo(offset, 3);
      expect(line.width - box.width).toBeCloseTo(-2 * offset, 3);
      const across = line.points.filter((_, i) => i % 2 === 0);
      expect(Math.max(...across) + Math.min(...across)).toBeCloseTo(line.width, 3);
    };
    const offset = glowOf()[0]!.x - pill().x;
    isAround();
    const start = pill();
    press("ArrowRight");
    clock += 40;
    surface.stepAnimations(clock);
    expect(pill().x).toBeGreaterThan(start.x);
    expect(pill().width).toBeGreaterThan(start.width);
    isAround();
    for (let i = 0; i < 60 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
      isAround();
    }
    expect(surface.animating).toBe(false);

    // The box of a focused button still changes its color smoothly.
    press("Tab");
    for (let i = 0; i < 60 && surface.animating; i++) surface.stepAnimations((clock += 16));
    const at = surface.placeOf(surface.named("Save")!);
    const button = () => shapes.filter(isPlainBox).find((shape) => Math.abs(shape.x - at.x) < 0.01 && Math.abs(shape.y - at.y) < 0.01)!;
    const before = button().color;
    surface.handle({ type: "pointer", x: at.x + 5, y: at.y + 5 });
    surface.draw();
    surface.stepAnimations((clock += 30));
    const middle = button().color;
    for (let i = 0; i < 60 && surface.animating; i++) surface.stepAnimations((clock += 16));
    const after = button().color;
    expect(after).not.toBe(before);
    expect(middle).not.toBe(before);
    expect(middle).not.toBe(after);
  });

  test("reducedMotion substitutes spatial layout glides with stationary opacity cross-fades", () => {
    let clock = 0;
    let lastShapes: Shape[] = [];
    const Demo = feature("rm", {
      state: { open: flag(false) },
      actions: { toggle: { run: (s) => void (s.open = !s.open) } },
      view(state) {
        return (
          <Stack gap="sm">
            {state.open && (
              <Surface key="panel" motion="spatial">
                <Text>Panel</Text>
              </Surface>
            )}
            <Surface key="footer" motion="spatial">
              <Text>Footer</Text>
            </Surface>
          </Stack>
        );
      },
    });
    const engine = new Engine(app({ title: "RM", features: [Demo], view: () => <Demo /> }));
    const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: clock, seed: 1 });
    const surface = new UiSurface({
      metrics,
      width: 400,
      height: 300,
      animate: true,
      reducedMotion: true,
      now: () => clock,
      render: () => engine.render(act),
      draw: (shapes) => void (lastShapes = shapes),
      copy() {},
    });
    surface.draw();
    const footerBefore = lastShapes.find((s): s is TextLine => "text" in s && s.text === "Footer")!.y;
    act("rm.toggle", {});
    surface.draw();
    const footerAfter = lastShapes.find((s): s is TextLine => "text" in s && s.text === "Footer")!.y;
    // Under reducedMotion, Footer snaps immediately without spatial translation, while Panel still cross-fades opacity!
    expect(footerAfter).toBeGreaterThan(footerBefore);
    const panel = lastShapes.find((s): s is TextLine => "text" in s && s.text === "Panel")!;
    expect(panel.alpha).toBe(0);
    clock += 32;
    surface.stepAnimations(clock);
    const panelMid = lastShapes.find((s): s is TextLine => "text" in s && s.text === "Panel")!;
    expect(panelMid.alpha!).toBeGreaterThan(0);
    expect(panelMid.alpha!).toBeLessThan(1);
  });

  test("ghost Press hover-out fade paints behind the button label rather than on top of it", () => {
    let clock = 0;
    let lastShapes: Shape[] = [];
    const Demo = feature("ghostHover", {
      state: {},
      actions: { noop: { run: () => {} } },
      view: (_s, a) => <Press label="Inbox" variant="ghost" onPress={() => a.noop()} />,
    });
    const engine = new Engine(app({ title: "Ghost", features: [Demo], view: () => <Demo /> }));
    const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: clock, seed: 1 });
    const surface = new UiSurface({
      metrics,
      width: 300,
      height: 200,
      animate: true,
      now: () => clock,
      render: () => engine.render(act),
      draw: (shapes) => void (lastShapes = shapes),
      copy() {},
    });
    surface.draw();
    const labelShape = lastShapes.find((s): s is TextLine => "text" in s && s.text === "Inbox")!;

    // Hover the ghost button so its hover background fades in
    clock += 16;
    surface.handle({ type: "pointer", x: labelShape.x + 2, y: labelShape.y + 2 });
    surface.draw();
    for (let i = 0; i < 15 && surface.animating; i++) {
      clock += 16;
      surface.stepAnimations(clock);
    }

    // Move pointer away: ghost background fades out and MUST paint behind the label text
    clock += 16;
    surface.handle({ type: "pointerLeave" });
    surface.draw();
    clock += 8;
    surface.stepAnimations(clock);

    const textIdx = lastShapes.findIndex((s) => "text" in s && s.text === "Inbox");
    const fadingBoxIdx = lastShapes.findIndex((s) => !("text" in s) && !("points" in s) && !("batch" in s) && (s.alpha ?? 1) < 1);
    expect(textIdx).toBeGreaterThanOrEqual(0);
    expect(fadingBoxIdx).toBeGreaterThanOrEqual(0);
    expect(fadingBoxIdx).toBeLessThan(textIdx);
  });

  test("Surface.emitPointer flushes pressed state transitions immediately within the cursor throttle window", () => {
    const emitted: { x: number; y: number; pressed?: boolean }[] = [];
    const Demo = feature("ptr", {
      state: {},
      actions: { noop: { run: () => {} } },
      view: (_s, a) => <Press label="Tap" onPress={() => a.noop()} />,
    });
    const engine = new Engine(app({ title: "Ptr", features: [Demo], view: () => <Demo /> }));
    const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
    const surface = new UiSurface({
      metrics,
      width: 300,
      height: 200,
      cursorThrottleMs: 1_000,
      onPointer: (pt) => {
        if (pt) emitted.push({ x: pt.x, y: pt.y, pressed: pt.pressed });
      },
      render: () => engine.render(act),
      draw() {},
      copy() {},
    });
    surface.draw();
    // First hover emits immediately; pressing 1ms later (well inside 1000ms throttle) must flush immediately too.
    surface.handle({ type: "pointer", x: 30, y: 30 });
    surface.handle({ type: "down", x: 30, y: 30, clicks: 1, shift: false });
    surface.handle({ type: "up", x: 30, y: 30 });
    surface.close();
    expect(emitted).toHaveLength(3);
    expect(emitted[0]!.pressed).toBeUndefined();
    expect(emitted[1]!.pressed).toBe(true);
    expect(emitted[2]!.pressed).toBeUndefined();
  });
});
