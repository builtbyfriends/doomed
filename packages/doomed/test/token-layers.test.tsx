/** @jsxImportSource doomed */
// Tests for `design.controls` metrics, `fromPalette()` 3-seed OKLCH generator, and `fromDTCG()` W3C DTCG 2025.10 importer.
import { describe, expect, test } from "bun:test";
import {
  app,
  Badge,
  Button,
  Choice,
  contrast,
  type Design,
  DtcgError,
  feature,
  fromDTCG,
  fromPalette,
  Input,
  Link,
  type Node,
  Press,
  Scroll,
  Stack,
  Surface as Card,
  Text,
  unreadable,
} from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { lookOf } from "@doomed/protocol/tokens";
import { designCss } from "@doomed/web";
import { isBox, type Line, type Shape } from "@doomed/window";

function renderScreen(view: () => Node, design: Design = { page: 0 }, isDark = false) {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Tokens", features: [Page], view: () => <Page /> }));
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 600,
    height: 400,
    design: { ...design, theme: isDark ? "dark" : "light" },
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  const at = (label: string) => surface.placeOf(surface.named(label)!);
  return { surface, shapes, at, shapesNow: () => shapes };
}

describe("design.controls (compact component metrics)", () => {
  test("a link glows too, also when it is drawn again", () => {
    const { surface, shapesNow } = renderScreen(() => <Link label="Read more" href="https://example.com" />, { controls: { focusRing: { glow: 6 } } });
    surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    for (let i = 0; i < 2; i++) {
      surface.draw();
      expect(shapesNow().filter((shape) => "points" in shape).length).toBe(6);
    }
  });

  test("the glow in the corner of a scrolled card stays inside the round corner", () => {
    const { surface, shapesNow } = renderScreen(
      () => (
        <Card padding="none">
          <Scroll>
            <Press label="Save" onPress={() => {}} />
          </Scroll>
        </Card>
      ),
      { controls: { focusRing: { glow: 6 } } },
    );
    surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    surface.draw();
    const glows = shapesNow().filter((shape) => "points" in shape);
    expect(glows.length).toBe(6);
    for (const line of glows) expect(line.clip?.round?.radius).toBeGreaterThan(0);
  });

  test("the focus ring glows around each control, but only with the focus", () => {
    const noop = () => {};
    const view = () => (
      <Stack align="start">
        <Press label="Save" onPress={noop} />
        <Input label="Email" value="" onChange={noop} />
        <Choice label="Plan" value="a" options={[{ value: "a", label: "Free" }, { value: "b", label: "Pro" }]} onChange={noop} />
      </Stack>
    );
    const color = { focusRing: { light: 0x00aa55, dark: 0x00aa55 } };
    const glowsOf = (design: Design, label?: string) => {
      const screen = renderScreen(view, design);
      if (label) for (let i = 0; i < 5 && screen.surface.focusedLabel !== label; i++) screen.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
      screen.surface.draw();
      return screen.shapesNow().filter((shape): shape is Line => "points" in shape && shape.color === 0x00aa55);
    };
    const design: Design = { color, controls: { focusRing: { glow: 6, opacity: 0.8 } } };
    expect(glowsOf(design)).toEqual([]);
    for (const label of ["Save", "Email", "Plan"]) {
      expect(glowsOf({ color }, label)).toEqual([]);
      const glows = glowsOf(design, label);
      expect(glows.length).toBe(6);
      // Each line is outside of the one before it, and fainter. All have few enough points for the GPU.
      for (const [i, line] of glows.entries()) {
        expect(line.points.length / 2).toBeLessThanOrEqual(32);
        expect(line.alpha!).toBeLessThan(i === 0 ? 0.41 : glows[i - 1]!.alpha!);
        if (i > 0) expect(line.width).toBeCloseTo(glows[i - 1]!.width + 2, 5);
      }
    }
    expect(designCss(design)).toContain(":focus-visible { box-shadow: 0 0 6px 4px color-mix(in srgb, var(--focus-ring) 80%, transparent); }");
    expect(designCss({ color })).not.toContain("color-mix(in srgb, var(--focus-ring)");
  });

  test("overrides button, compact button, input, choice, and line-height metrics in native layout", () => {
    const noop = () => {};
    const view = () => (
      <Stack align="start">
        <Press label="Save" onPress={noop} />
        <Press label="Small" compact onPress={noop} />
        <Stack direction="row">
          <Input label="Email" value="" onChange={noop} />
        </Stack>
        <Stack direction="row">
          <Choice label="Plan" value="a" options={[{ value: "a", label: "Free" }, { value: "b", label: "Pro" }]} onChange={noop} />
        </Stack>
      </Stack>
    );

    const base = renderScreen(view, { page: 0 });
    const tuned = renderScreen(view, {
      page: 0,
      controls: {
        button: { padding: { x: 24, y: 12 }, compactPadding: { x: 10, y: 6 }, radius: "lg" },
        input: { padding: { x: 18, y: 11 }, width: 320, radius: 4 },
        choice: { padding: { x: 20, y: 10 }, inset: 4, radius: "md" },
        lineHeight: { text: 1.6, heading: 1.3 },
      },
    });

    // Button grew by +22px wide (2*(24-13)) and grew taller (line-height 1.6 + 2*12 vs 1.45 + 2*7)
    expect(tuned.at("Save").width - base.at("Save").width).toBe(22);
    expect(tuned.at("Save").height).toBeGreaterThan(base.at("Save").height);
    expect(tuned.at("Small").width - base.at("Small").width).toBe(4);
    expect(tuned.at("Email").width).toBe(320);
    expect(base.at("Email").width).toBe(220);
    expect(tuned.at("Plan").width).toBeGreaterThan(base.at("Plan").width);

    // Button box uses radius "lg" (16px)
    const boxes = tuned.shapes.filter(isBox);
    expect(boxes.some((b) => b.radius === 16)).toBe(true);
    // Input box uses radius 4px
    expect(boxes.some((b) => b.width === 320 && b.radius === 4)).toBe(true);
  });

  test("resolves token names inside design.controls and mirrors them to web CSS vars", () => {
    const design: Design = {
      space: { sm: 10, lg: 28 },
      radius: { md: 14 },
      controls: {
        button: { padding: { x: "lg", y: "sm" }, radius: "md" },
        input: { width: 280, padding: "sm", radius: "none" },
        choice: { inset: 3, padding: { x: "sm", y: 6 } },
      },
    };
    const look = lookOf(design, false);
    expect(look.controls.button.padding).toEqual({ x: 28, y: 10 });
    expect(look.controls.button.radius).toBe(14);
    expect(look.controls.input).toEqual({ padding: { x: 10, y: 10 }, width: 280, radius: 0 });
    expect(look.controls.choice.inset).toBe(3);

    const css = designCss(design);
    expect(css).toContain("--btn-pad-x: 28px;");
    expect(css).toContain("--btn-pad-y: 10px;");
    expect(css).toContain("--btn-radius: 14px;");
    expect(css).toContain("--input-width: 280px;");
    expect(css).toContain("--input-radius: 0px;");
    expect(css).toContain("--choice-inset: 3px;");
    expect(css).toContain("--choice-pad-x: 10px;");
    expect(css).toContain("--choice-pad-y: 6px;");
  });
});

describe("fromPalette() 3-seed OKLCH theme generator", () => {
  test("derives complete WCAG-compliant light & dark themes from a single light or dark seed", () => {
    const lightSeeded = fromPalette({ background: 0xf7f4ee, text: 0x1b1917, accent: 0xd9480f });
    expect(unreadable(lightSeeded)).toEqual([]);
    expect(lightSeeded.color!.background!.light).toBe(0xf7f4ee);
    expect(lightSeeded.color!.background!.dark).not.toBe(0xf7f4ee);

    const darkSeeded = fromPalette({ background: 0x0f1117, text: 0xf0f4f8, accent: 0x60a5fa });
    expect(unreadable(darkSeeded)).toEqual([]);
    expect(darkSeeded.color!.background!.dark).toBe(0x0f1117);
    expect(darkSeeded.color!.background!.light).not.toBe(0x0f1117);
  });

  test("guarantees readable contrast across extreme & adversarial seeds (including mid-luminance accents)", () => {
    const seeds = [
      { background: 0xffffff, text: 0x000000, accent: 0xffd400 },
      { background: 0x000000, text: 0xffffff, accent: 0x00ffff },
      { background: 0xf0f4ff, text: 0x1e293b, accent: 0x777777 }, // mid-luminance dead-zone accent!
      { background: 0x1c1917, text: 0x57534e, accent: 0xf43f5e }, // low-contrast input text
      { background: 0xfffbeb, text: 0x92400e, accent: 0x10b981 },
      { background: { light: 0xfafaf9, dark: 0x111113 }, text: { light: 0x18181b, dark: 0xf4f4f5 }, accent: { light: 0x6d28d9, dark: 0xc4b5fd } },
    ];
    for (const seed of seeds) {
      const design = fromPalette(seed);
      expect(unreadable(design)).toEqual([]);
      for (const isDark of [false, true]) {
        const look = lookOf(design, isDark);
        expect(contrast(look.color.text, look.color.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(look.color.muted, look.color.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(look.color.onAccent, look.color.accent)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("fromDTCG() W3C DTCG 2025.10 importer", () => {
  test("resolves Format 2025.10 ($type inheritance, $root, $extends, aliases), Color 2025.10 (oklch, display-p3, srgb), and keeps primitive.* private", () => {
    const light = {
      primitive: {
        color: {
          $type: "color",
          stone: {
            50: { $value: { colorSpace: "oklch", components: [0.97, 0.004, 90] } },
            950: { $value: { colorSpace: "srgb", components: [0.09, 0.09, 0.08] } },
          },
          brand: {
            $root: { $value: { colorSpace: "display-p3", components: [0.15, 0.35, 0.92] } },
            gold: { $value: { colorSpace: "oklch", components: [0.85, 0.35, 95] } }, // out-of-gamut sRGB -> gamut bisected!
          },
        },
        space: {
          $type: "dimension",
          sm: { $value: { value: 0.5, unit: "rem" } }, // 8px
          md: { $value: { value: 18, unit: "px" } },
        },
        buttonBase: {
          $type: "dimension",
          paddingX: { $value: { value: 18, unit: "px" } },
          paddingY: { $value: { value: 10, unit: "px" } },
        },
      },
      semantic: {
        color: {
          $type: "color",
          background: { $value: "{primitive.color.stone.50}" },
          text: { $value: "{primitive.color.stone.950}" },
          accent: { $value: "{primitive.color.brand}" },
          gold: { $value: "{primitive.color.brand.gold}", $deprecated: "Use semantic.color.accent" },
        },
        space: {
          $type: "dimension",
          sm: { $value: "{primitive.space.sm}" },
          md: { $value: "{primitive.space.md}" },
        },
      },
      component: {
        button: {
          $extends: "{primitive.buttonBase}",
          radius: { $type: "dimension", $value: { value: 14, unit: "px" } },
        },
      },
    };

    const imported = fromDTCG(light, { strictTiers: true, customColors: ["gold"] as const });

    // `primitive.*` is strictly private — never exported into customColors or colors!
    expect(Object.keys(imported.colors)).toEqual(["gold"]);
    expect(imported.design.space).toEqual({ sm: 8, md: 18 });
    expect(imported.design.controls?.button).toEqual({ padding: { x: 18, y: 10 }, radius: 14 });
    expect(imported.warnings.some((w) => w.includes("$deprecated"))).toBe(true);
    expect(unreadable(imported.design)).toEqual([]);

    // Works end-to-end in JSX with typed `imported.colors.gold` (and typos fail tsc!)
    const _typoCheck = () => {
      // @ts-expect-error "gld" does not exist on imported.colors
      return imported.colors.gld;
    };
    expect(typeof _typoCheck).toBe("function");

    const rendered = renderScreen(
      () => (
        <Stack align="start">
          <Button label="Go" color={imported.colors.gold} onPress={() => {}} />
          <Badge label="Gold" color={imported.colors.gold} />
        </Stack>
      ),
      imported.design,
    );
    expect(rendered.shapes.length).toBeGreaterThan(2);
  });

  test("evaluates DTCG 2025.10 Resolver documents (sets + theme & density modifiers)", () => {
    const resolver = {
      version: "2025.10",
      sets: {
        base: {
          sources: [
            {
              primitive: {
                $type: "color",
                paper: { $value: "#fafaf8" },
                ink: { $value: "#141413" },
                obsidian: { $value: "#121211" },
                chalk: { $value: "#f2f2ee" },
                cobalt: { $value: "#2558d4" },
                sky: { $value: "#7ca5ff" },
              },
            },
          ],
        },
      },
      modifiers: {
        theme: {
          default: "light",
          contexts: {
            light: [
              {
                semantic: {
                  color: {
                    $type: "color",
                    background: { $value: "{primitive.paper}" },
                    text: { $value: "{primitive.ink}" },
                    accent: { $value: "{primitive.cobalt}" },
                    highlight: { $value: "{primitive.cobalt}" },
                  },
                },
              },
            ],
            dark: [
              {
                semantic: {
                  color: {
                    $type: "color",
                    background: { $value: "{primitive.obsidian}" },
                    text: { $value: "{primitive.chalk}" },
                    accent: { $value: "{primitive.sky}" },
                    highlight: { $value: "{primitive.sky}" },
                  },
                },
              },
            ],
          },
        },
        density: {
          default: "default",
          contexts: {
            default: [{ component: { button: { $type: "dimension", paddingX: { $value: "16px" }, paddingY: { $value: "8px" } } } }],
            compact: [{ component: { button: { $type: "dimension", paddingX: { $value: "10px" }, paddingY: { $value: "4px" } } } }],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }, { $ref: "#/modifiers/density" }],
    };

    const compact = fromDTCG(resolver, { modifiers: { density: "compact" }, customColors: ["highlight"] as const });
    expect(compact.design.color?.background).toEqual({ light: 0xfafaf8, dark: 0x121211 });
    expect(compact.design.color?.accent).toEqual({ light: 0x2558d4, dark: 0x7ca5ff });
    expect(compact.colors.highlight.light).toBe(0x2558d4);
    expect(compact.colors.highlight.dark).toBe(0x7ca5ff);
    expect(compact.design.controls?.button?.padding).toEqual({ x: 10, y: 4 });
    expect(unreadable(compact.design)).toEqual([]);
  });

  test("supports custom path remapping and reports structured DtcgError on cycles, literals, and missing aliases", () => {
    const mapped = fromDTCG(
      {
        palette: { bg: { $type: "color", $value: "#f8f8f5" }, brand: { $type: "color", $value: "#c2410c" } },
        btn: { px: { $type: "dimension", $value: "22px" } },
      },
      {
        customColors: ["ember"] as const,
        map: {
          color: { background: "palette.bg" },
          customColors: { ember: "palette.brand" },
          controls: { button: { paddingX: "btn.px" } },
        },
      },
    );
    expect(mapped.design.color?.background?.light).toBe(0xf8f8f5);
    expect(mapped.colors.ember.light).toBe(0xc2410c);
    expect(mapped.design.controls?.button?.padding).toEqual({ x: 22, y: 7 });

    // Strict tiers reject raw literals in semantic.*
    expect(() =>
      fromDTCG({ semantic: { color: { accent: { $type: "color", $value: "#2558d4" } } } }, { strictTiers: true }),
    ).toThrow(DtcgError);
    try {
      fromDTCG({ semantic: { color: { accent: { $type: "color", $value: "#2558d4" } } } }, { strictTiers: true });
    } catch (e) {
      expect((e as DtcgError).code).toBe("semantic-literal");
    }

    // Alias cycles report exact cycle witness
    try {
      fromDTCG({
        primitive: {
          a: { $type: "color", $value: "{primitive.b}" },
          b: { $type: "color", $value: "{primitive.a}" },
        },
      });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DtcgError);
      expect((e as DtcgError).code).toBe("alias-cycle");
      expect((e as DtcgError).message).toContain("primitive.a -> primitive.b -> primitive.a");
    }

    // Missing declared customColor fails at parse time (parse, don't validate)
    try {
      fromDTCG({ semantic: { color: { accent: { $type: "color", $value: "#2558d4" } } } }, { customColors: ["missing"] as const });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DtcgError);
      expect((e as DtcgError).code).toBe("missing-custom-color");
    }
  });
});
