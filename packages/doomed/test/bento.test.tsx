/** @jsxImportSource doomed */
// Tests for the bento layout: how cards are placed, and that the window and the web page agree on it.
import { describe, expect, test } from "bun:test";
import { app, Bento, BentoCard, feature, Text } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { packBento, type TileSize } from "@doomed/ui/bento";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { mountWebApp } from "@doomed/web";
import type { Box, Shape } from "@doomed/window";

const SIZES: readonly TileSize[] = ["small", "wide", "tall", "large", "full"];

describe("packBento", () => {
  test("a small card left over at the end shares the last two rows", () => {
    const { cells } = packBento(["large", "large", ...new Array<TileSize>(5).fill("small")], 4);
    expect(cells.slice(2).map(({ row }) => row)).toEqual([2, 2, 2, 3, 3]);
    expect(Math.max(...cells.slice(2).map(({ columns }) => columns))).toBe(2);
  });

  test("puts later cards in gaps and keeps the sizes when they fit", () => {
    const { cells } = packBento(["wide", "tall", "small", "small", "small", "small"], 4);
    expect(cells).toEqual([
      { column: 0, row: 0, columns: 2, rows: 1 },
      { column: 2, row: 0, columns: 1, rows: 2 },
      { column: 3, row: 0, columns: 1, rows: 1 },
      { column: 0, row: 1, columns: 1, rows: 1 },
      { column: 1, row: 1, columns: 1, rows: 1 },
      { column: 3, row: 1, columns: 1, rows: 1 },
    ]);
  });

  test("shares the free room of the last row", () => {
    expect(packBento(["small", "small"], 4).cells.map((cell) => cell.columns)).toEqual([2, 2]);
    expect(packBento(["small", "small", "small"], 4).cells.map((cell) => cell.columns)).toEqual([2, 1, 1]);
  });

  test("a high card doesn't grow at the end if small cards can go there", () => {
    const { cells } = packBento(["small", "small", "wide", "small", "small", "small", "large"], 4);
    expect(cells.at(-1)).toMatchObject({ columns: 2, rows: 2 });
  });

  test("leaves no gaps and no overlaps for each order of up to five cards in one to five columns", () => {
    for (let columns = 1; columns <= 5; columns++) {
      for (let count = 1; count <= 5; count++) {
        for (let order = 0; order < SIZES.length ** count; order++) {
          const sizes = Array.from({ length: count }, (_, index) => SIZES[Math.floor(order / SIZES.length ** index) % SIZES.length]!);
          const { cells, evenRows } = packBento(sizes, columns);
          const taken = new Set<number>();
          let area = 0;
          for (const { column, row, columns: width, rows } of cells) {
            area += width * rows;
            for (let r = row; r < row + rows; r++) for (let c = column; c < column + width; c++) taken.add(r * columns + c);
          }
          if (area !== taken.size || area !== columns * evenRows.length) throw new Error(`${sizes.join(" ")} in ${columns} columns`);
        }
      }
    }
  });
});

const CARDS: readonly { size: TileSize; name: string; lines: number }[] = [
  { size: "full", name: "Header", lines: 1 },
  { size: "wide", name: "Files", lines: 6 },
  { size: "tall", name: "Queue", lines: 9 },
  { size: "small", name: "Price", lines: 1 },
  { size: "small", name: "Trash", lines: 2 },
  { size: "small", name: "Toolbar", lines: 1 },
  { size: "small", name: "Tokens", lines: 3 },
];
const Demo = feature("bento", {
  state: {},
  actions: {},
  view: () => (
    <Bento label="Cards">
      {CARDS.map(({ size, name, lines }) => (
        <BentoCard key={name} size={size} title={name} detail="About it." tags={["Tag"]}>
          {Array.from({ length: lines }, (_, line) => (
            <Text key={line}>{`${name} ${line}`}</Text>
          ))}
        </BentoCard>
      ))}
    </Bento>
  ),
});
const definition = app({ title: "Bento", features: [Demo], view: () => <Demo /> });

function cardsAt(width: number) {
  const engine = new Engine(definition);
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width,
    height: 4000,
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  const radius = surface.look.radius.lg;
  const boxes = shapes.filter((shape): shape is Box => "color" in shape && !("text" in shape) && "radius" in shape && shape.radius === radius);
  expect(boxes.length).toBe(CARDS.length);
  const textY = (text: string) => shapes.find((shape) => "text" in shape && shape.text === text)!.y;
  return { card: Object.fromEntries(CARDS.map(({ name }, index) => [name, boxes[index]!])), textY };
}

describe("Bento in the window", () => {
  test("rows have the same height, a tall card has two rows, and a full card is only as high as its content", () => {
    const { card } = cardsAt(1200);
    const { Header, Files, Queue, Price, Trash } = card as Record<string, Box>;
    expect(Files!.y).toBe(Queue!.y);
    expect(Files!.y).toBe(Price!.y);
    expect(Files!.height).toBe(Price!.height);
    expect(Trash!.height).toBe(Price!.height);
    expect(Queue!.y + Queue!.height).toBe(Trash!.y + Trash!.height);
    expect(Header!.height).toBeLessThan(Price!.height);
    const right = (box: Box) => box.x + box.width;
    expect(right(Header!)).toBe(right(Price!));
  });

  test("captions are in one line at the bottom, and the content is in the middle of the room above", () => {
    const { card, textY } = cardsAt(1200);
    expect(textY("Price")).toBe(textY("Files"));
    expect(textY("Price 0")).toBeGreaterThan(textY("Files 0"));
    expect(textY("Price 0") - card.Price!.y).toBeLessThan(card.Price!.height / 2);
  });

  test("a narrow window has one column, and each card is only as high as its content", () => {
    const { card } = cardsAt(420);
    const boxes = Object.values(card);
    expect(new Set(boxes.map((box) => box.x)).size).toBe(1);
    expect(card.Price!.height).toBeLessThan(card.Queue!.height);
    for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.y).toBeGreaterThan(boxes[index - 1]!.y + boxes[index - 1]!.height);
  });
});

describe("Bento on the web", () => {
  test("sets the place of each card, and has fewer columns when the grid gets narrow", () => {
    let width = 1200;
    const observers: (() => void)[] = [];
    const makeElement = (tag: string): any => {
      const children: any[] = [];
      const attributes = new Map<string, string>();
      return {
        tagName: tag.toUpperCase(),
        className: "",
        style: {},
        children,
        childNodes: children,
        textContent: "",
        get clientWidth() {
          return width;
        },
        setAttribute: (name: string, value: string) => attributes.set(name, value),
        removeAttribute: (name: string) => attributes.delete(name),
        getAttribute: (name: string) => attributes.get(name) ?? null,
        appendChild: (child: any) => (children.push(child), child),
        insertBefore(child: any, before: any) {
          const index = children.indexOf(before);
          children.splice(index < 0 ? children.length : index, 0, child);
          return child;
        },
        removeChild: (child: any) => children.splice(children.indexOf(child), 1)[0],
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width, height: 100 }),
      };
    };
    const scope = globalThis as any;
    const names = ["document", "ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame", "addEventListener", "removeEventListener"];
    const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(scope, name)] as const);
    scope.document = { title: "", activeElement: null, body: makeElement("body"), createElement: makeElement, getElementById: () => null, addEventListener() {}, removeEventListener() {} };
    scope.ResizeObserver = class {
      constructor(changed: () => void) {
        observers.push(changed);
      }
      observe() {}
      disconnect() {}
    };
    scope.requestAnimationFrame = () => 1;
    scope.cancelAnimationFrame = () => {};
    scope.addEventListener = scope.removeEventListener = () => {};
    try {
      const root = makeElement("div");
      const stop = mountWebApp(definition, { root, webMcp: false, syncUrl: false });
      const find = (node: any): any => (node.className.includes("dm-grid") ? node : node.children.map(find).find(Boolean));
      const grid = find(root);
      const places = () => grid.children.map(({ style }: any) => `${style.gridRow}, ${style.gridColumn}`);
      expect(grid.style.gridTemplateRows).toBe("auto 1fr 1fr");
      expect(places().slice(0, 4)).toEqual(["1 / span 1, 1 / span 4", "2 / span 1, 1 / span 2", "2 / span 2, 3 / span 1", "2 / span 1, 4 / span 1"]);
      expect(observers.length).toBe(1);
      width = 400;
      observers[0]!();
      expect(grid.style.gridTemplateColumns).toBe("repeat(1, minmax(0, 1fr))");
      expect(places()).toEqual(CARDS.map((_, index) => `${index + 1} / span 1, 1 / span 1`));
      stop();
    } finally {
      for (const [name, property] of before) {
        if (property) Object.defineProperty(scope, name, property);
        else delete scope[name];
      }
    }
  });
});
