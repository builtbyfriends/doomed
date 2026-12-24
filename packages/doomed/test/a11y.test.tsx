/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { CString, type Pointer } from "bun:ffi";
import { app, Canvas, Choice, Divider, Input, Press, Stack, Surface, Text, rects } from "../src";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface as UiSurface } from "../src/ui/surface";
import type { A11yNode, Page, Shape } from "../src/window";
import { Viewport } from "../src/window/viewport";
import { AccessibilityTree, attachAccessibility, doomedViewClass } from "../src/window/macos/a11y";
import { message, nsString, selector, withAutoreleasePool, type ObjectPointer } from "../src/window/objc";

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

  if (process.platform === "darwin") {
    test("maps A11yNodes to live macOS NSAccessibilityElements with AppKit coordinates and press dispatch", () => {
      const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
      const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
      const getInt = message({ args: ["ptr", "ptr"], returns: "i64" });
      const getObj = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
      const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
      const copyVal = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "void" });
      const run = message({ args: ["ptr", "ptr"], returns: "void" });
      const strOf = (p: ObjectPointer | null) => (p ? new CString(get(p, selector("UTF8String")) as Pointer).toString() : null);

      const nodes: A11yNode[] = [
        { role: "heading", label: "Shop", x: 20, y: 10, width: 100, height: 30 },
        { role: "button", label: "Add Mug", group: "Catalog", x: 20, y: 50, width: 90, height: 32 },
        { role: "input", label: "Search", value: "lamp", x: 20, y: 100, width: 220, height: 32, focused: true },
        { role: "option", label: "Dark", group: "Theme", selected: true, x: 20, y: 150, width: 70, height: 32 },
      ];

      const pressed: string[] = [];
      withAutoreleasePool(() => {
        const view = get(get(doomedViewClass(), selector("alloc")), selector("init"))!;
        const tree = new AccessibilityTree(view);
        const detach = attachAccessibility(view, () => tree.children(nodes, 400, (node) => pressed.push(node.label)));

        const children = get(view, selector("accessibilityChildren"))!;
        expect(Number(getInt(children, selector("count")))).toBe(4);

        const heading = getAt(children, selector("objectAtIndex:"), 0n)!;
        expect(strOf(get(heading, selector("accessibilityRole")))).toBe("AXStaticText");
        expect(strOf(get(heading, selector("accessibilityRoleDescription")))).toBe("heading");
        expect(strOf(get(heading, selector("accessibilityLabel")))).toBe("Shop");

        const button = getAt(children, selector("objectAtIndex:"), 1n)!;
        expect(strOf(get(button, selector("accessibilityRole")))).toBe("AXButton");
        expect(strOf(get(button, selector("accessibilityLabel")))).toBe("Add Mug");
        expect(strOf(get(button, selector("accessibilityHelp")))).toBe("Catalog");
        expect(getBool(button, selector("isAccessibilityEnabled"))).toBe(true);

        // AppKit Y = viewHeight(400) - y(50) - height(32) = 318
        const rect = new Float64Array(4);
        copyVal(getObj(button, selector("valueForKey:"), nsString("accessibilityFrameInParentSpace")), selector("getValue:size:"), rect, BigInt(rect.byteLength));
        expect([...rect]).toEqual([20, 318, 90, 32]);

        // VoiceOver press action routes straight back to Doomed's onPress callback.
        expect(getBool(button, selector("accessibilityPerformPress"))).toBe(true);
        expect(pressed).toEqual(["Add Mug"]);

        const input = getAt(children, selector("objectAtIndex:"), 2n)!;
        expect(strOf(get(input, selector("accessibilityRole")))).toBe("AXTextField");
        expect(strOf(get(input, selector("accessibilityValue")))).toBe("lamp");
        expect(getBool(input, selector("isAccessibilityFocused"))).toBe(true);

        const option = getAt(children, selector("objectAtIndex:"), 3n)!;
        expect(strOf(get(option, selector("accessibilityRole")))).toBe("AXRadioButton");
        expect(getBool(option, selector("isAccessibilitySelected"))).toBe(true);

        detach();
        tree.destroy();
        run(view, selector("release"));
      });
    });
  }
});
