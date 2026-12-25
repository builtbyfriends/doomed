/** @jsxImportSource doomed */
// Tests for the padding of buttons and stacks, and for strips that take the height of the window.
import { describe, expect, test } from "bun:test";
import { app, Divider, feature, ListRow, type Node, Press, Scroll, Stack, Surface as Card } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { designCss } from "@doomed/web";

function open(view: () => Node, height = 300) {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Room", features: [Page], view: () => <Page /> }));
  const surface = new Surface({ metrics: estimatedMetrics, width: 400, height, design: { page: 0 }, render: () => engine.render(() => {}), draw() {}, copy() {} });
  surface.draw();
  const at = (name: string) => surface.placeOf(surface.named(name)!);
  return Object.assign(at, { surface });
}
const Part = ({ name, height = 20 }: { name: string; height?: number }) => <Card label={name} padding="none" border="none" minHeight={height} />;
const press = () => {};

describe("padding", () => {
  test("of a row and a column is around the children", () => {
    const at = open(() => (
      <Stack gap="none">
        <Stack direction="row" padding={{ x: "md", y: "xs" }} label="Row" start={<Press label="Left" onPress={press} />} end={<Press label="Right" onPress={press} />} />
        <Stack gap="none" padding="sm" divided label="Column">
          <Part name="A" />
          <Part name="B" />
        </Stack>
        <Part name="After" />
      </Stack>
    ));
    const [row, column] = [at("Row"), at("Column")];
    expect([at("Left").x - row.x, at("Left").y - row.y]).toEqual([16, 4]);
    expect(row.x + row.width - at("Right").x - at("Right").width).toBe(16);
    expect(row.height).toBe(at("Left").height + 8);
    expect(at("A")).toMatchObject({ x: 8, y: column.y + 8, width: 384 });
    expect(column.height).toBe(8 + 20 + 1 + 20 + 8);
    expect(at("After").y).toBe(column.y + column.height);
  });

  test("of a divided row is on both sides of the line", () => {
    const at = open(() => (
      <Stack direction="row" gap="lg" divided>
        <Stack width="fill"><Part name="A" /></Stack>
        <Stack width="fill"><Part name="B" /></Stack>
      </Stack>
    ));
    expect(at("B").x - at("A").width).toBe(24 + 1 + 24);
  });

  test("is a part of `minHeight`, and of a height that fills", () => {
    const at = open(() => (
      <Stack height="fill" gap="none" padding="lg">
        <Stack direction="row" minHeight={60} padding="sm" label="Row">
          <Part name="A" />
        </Stack>
        <Card height="fill" label="Rest" />
      </Stack>
    ));
    expect(at("Row").height).toBe(60);
    expect(at("A").y - at("Row").y).toBe(20);
    expect(at("Rest").y + at("Rest").height).toBe(300 - 24);
  });

  test("can be for some sides only, in tokens or pixels", () => {
    const at = open(() => (
      <Stack gap="none" align="start">
        <Stack gap="none" padding={{ x: 12, bottom: "md" }} label="Column">
          <Part name="A" />
        </Stack>
        <Stack direction="row" gap="none" minHeight={60} padding={{ left: 3, top: 10, y: 4 }} label="Row">
          <Press label="B" onPress={press} />
        </Stack>
        <Part name="After" />
      </Stack>
    ));
    const [column, row, b] = [at("Column"), at("Row"), at("B")];
    expect([at("A").x - column.x, at("A").y - column.y, column.height]).toEqual([12, 0, 20 + 16]);
    expect([b.x - row.x, row.height, at("After").y]).toEqual([3, 60, row.y + 60]);
    // In the middle of what the padding leaves.
    expect(b.y - row.y).toBe(10 + Math.round((60 - 14 - b.height) / 2));
  });

  test("leaves the usual room of a button, unless it has its own", () => {
    const at = open(() => (
      <Stack align="start">
        <Press label="Usual" onPress={press} />
        <Press label="Roomy" padding={{ x: "lg", y: "md" }} onPress={press} />
        <Press label="Tight" compact padding="none" onPress={press} />
        <Press label="Small" compact onPress={press} />
        <ListRow label="Item" padding={{ x: "sm", y: "md" }} onPress={press} />
      </Stack>
    ));
    expect(at("Roomy").height - at("Usual").height).toBe(2 * 16 - 2 * 7);
    expect(at("Small").height - at("Tight").height).toBe(8);
    expect(at("Item").height).toBeGreaterThan(32);
  });
});

describe("a strip", () => {
  const board = (height: number) =>
    open(
      () => (
        <Stack height="fill" gap="none">
          <Part name="Bar" height={40} />
          <Scroll direction="row" height="fill" label="Board" gap="sm">
            {["One", "Two", "Three"].map((name) => (
              <Card key={name} label={name} width="fill" maxWidth={200} height="fill" padding="none">
                <Scroll label={`Cards of ${name}`} gap="none">
                  {Array.from({ length: 20 }, (_, id) => <Part key={id} name={`${name} ${id}`} />)}
                </Scroll>
              </Card>
            ))}
            <Part name="Add" />
          </Scroll>
        </Stack>
      ),
      height,
    );

  test("takes the height that is left, and its columns keep their width", () => {
    for (const height of [300, 160]) {
      const at = board(height);
      expect(at("Board")).toMatchObject({ y: 40, width: 400, height: height - 40 });
      for (const name of ["One", "Two", "Three"]) expect(at(name)).toMatchObject({ y: 40, width: 200, height: height - 40 });
      expect(at("Two").x).toBe(208);
      expect(at("Add")).toMatchObject({ y: 40, height: 20 });
    }
  });

  test("scrolls sideways, and each of its columns up and down", () => {
    const at = board(300);
    const wheel = (byX: number, by: number) => {
      at.surface.handle({ type: "scroll", x: 100, y: 150, by, byX });
      at.surface.draw();
    };
    wheel(0, 50);
    expect(at("One 5").y).toBe(40 + 100 - 50);
    expect(at("One").x).toBe(0);
    // A hand never moves exactly sideways.
    wheel(60, 3);
    expect(at("One").x).toBe(-60);
    expect(at("One 5").y).toBe(90);
    // One event of a swipe can go another way than the rest.
    at.surface.handle({ type: "scroll", x: 100, y: 150, by: 3, byX: 1, isSideways: true });
    at.surface.handle({ type: "scroll", x: 100, y: 150, by: 1, byX: 3, isSideways: false });
    at.surface.draw();
    expect([at("One").x, at("One 5").y]).toEqual([-61, 89]);
  });

  test("without a height is as high as its highest child, and so is what fills it", () => {
    const at = open(() => (
      <Stack gap="none">
        <Scroll direction="row" label="Strip">
          <Part name="High" height={80} />
          <Card label="Fills" height="fill" padding="none" />
          <Part name="Low" />
        </Scroll>
        <Divider />
      </Stack>
    ));
    expect(at("Strip").height).toBe(80);
    expect(at("Fills")).toMatchObject({ y: 0, height: 80 });
    expect(at("Low").y).toBe(30);
  });
});

test("a row that wraps respects `align` in the browser", () => {
  const css = designCss({});
  // It has to win from the rule that centers the children of a row.
  for (const rule of [".dm-stack.dm-row.dm-align-start { align-items: flex-start; }", ".dm-stack.dm-row.dm-align-end { align-items: flex-end; }"]) {
    expect(css.indexOf(rule)).toBeGreaterThan(css.indexOf(".dm-stack.dm-row { "));
  }
});
