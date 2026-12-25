/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { app, Canvas, Choice, Divider, Input, Press, Stack, Surface, Text, rects } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface as UiSurface } from "@doomed/ui/surface";
import type { Page, Shape } from "@doomed/window";
import { Viewport } from "@doomed/window/viewport";

const noopCall = () => {};

describe("semantic accessibility tree", () => {
  test("extracts roles, labels, values, groups, disabled, selected, and skips decorative dividers", () => {
    const pages: Page[] = [];
    const engine = new Engine(
      app({
        title: "A11yTest",
        features: [],
        view: () => (
          <Stack label="Main">
            <Text role="heading" size="lg">
              Settings
            </Text>
            <Divider />
            <Surface label="Profile">
              <Input label="Display name" value="Zack" onChange={() => {}} />
              <Choice
                label="Theme"
                value="dark"
                options={[
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
                onChange={() => {}}
              />
              <Press label="Save" onPress={() => {}} />
              <Press label="Delete" disabled onPress={() => {}} />
            </Surface>
            <Canvas label="Preview" width={200} height={80} shapes={[]} />
            <Text role="status">Saved</Text>
          </Stack>
        ),
      }),
    );
    const surface = new UiSurface({
      metrics: estimatedMetrics,
      width: 600,
      height: 500,
      render: () => engine.render(noopCall),
      draw: (_shapes: Shape[], page: Page) => pages.push(page),
      copy: () => {},
    });
    surface.draw();

    expect(pages).toHaveLength(1);
    const a11y = pages[0]!.a11y!;
    expect(a11y).toBeDefined();
    expect(a11y.map((n) => [n.role, n.label])).toEqual([
      ["heading", "Settings"],
      ["input", "Display name"],
      ["option", "Light"],
      ["option", "Dark"],
      ["button", "Save"],
      ["button", "Delete"],
      ["canvas", "Preview"],
      ["status", "Saved"],
    ]);

    const input = a11y.find((n) => n.role === "input")!;
    expect(input.value).toBe("Zack");
    expect(input.group).toBe("Profile");

    const darkOpt = a11y.find((n) => n.label === "Dark")!;
    expect(darkOpt.selected).toBe(true);
    expect(darkOpt.group).toBe("Theme");

    const del = a11y.find((n) => n.label === "Delete")!;
    expect(del.disabled).toBe(true);
  });

  test("omits a11y from Page on pure canvas animation frames (zero IPC overhead)", () => {
    let frame = 0;
    const pages: Page[] = [];
    const engine = new Engine(
      app({
        title: "AnimTest",
        features: [],
        view: () => {
          const batch = rects(1);
          batch.add(frame * 4, 10, 10, 10, "accent");
          return <Canvas label="Squares" width={300} height={200} shapes={[batch]} />;
        },
      }),
    );

    const surface = new UiSurface({
      metrics: estimatedMetrics,
      width: 400,
      height: 300,
      render: () => engine.render(noopCall),
      draw: (_shapes, page) => pages.push(page),
      copy: () => {},
    });

    surface.draw();
    expect(pages[0]!.a11y).toHaveLength(1);

    frame = 1;
    surface.draw();
    expect(pages).toHaveLength(2);
    expect(pages[1]!.a11y).toBeUndefined();

    // Viewport retains the previous a11y nodes across canvas-only frames.
    const viewport = new Viewport(() => {});
    viewport.draw([], pages[0], 300);
    viewport.draw([], pages[1], 300);
    expect(viewport.a11y(300)).toHaveLength(1);
    expect(viewport.a11y(300)[0]!.label).toBe("Squares");
  });

  test("only visits visible rows on a 5,000-row list", () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `Item ${i}`);
    const engine = new Engine(
      app({
        title: "LongList",
        features: [],
        view: () => <Stack>{rows.map((row) => <Text>{row}</Text>)}</Stack>,
      }),
    );
    const surface = new UiSurface({
      metrics: estimatedMetrics,
      width: 400,
      height: 300,
      render: () => engine.render(noopCall),
      draw: () => {},
      copy: () => {},
    });
    const start = performance.now();
    surface.draw();
    const visible = surface.a11y;
    const elapsed = performance.now() - start;

    expect(visible.length).toBeGreaterThan(5);
    expect(visible.length).toBeLessThan(30);
    expect(visible[0]!.label).toBe("Item 0");
    expect(elapsed).toBeLessThan(500);
  });
});
