import { expect, test } from "bun:test";
import { Drawings } from "@doomed/window/drawings";
import type { Page, Shape } from "@doomed/window";

const shapes = (y: number): Shape[] => [{ x: 0, y, width: 1, height: 1, color: 0xffffff }];
const page = (jump: boolean): Page => ({ height: 100, from: 0, to: 100, position: 0, jump, background: 0 });

test("a window that can't keep up gets the newest drawing, not all of them", () => {
  const sent: [Shape[], Page?][] = [];
  const drawings = new Drawings((...drawing) => sent.push(drawing));

  drawings.draw(shapes(1), page(false));
  // One to draw, and one that is there when that is done.
  for (let y = 2; y <= 5; y++) drawings.draw(shapes(y), page(false));
  expect(sent).toEqual([[shapes(1), page(false)], [shapes(2), page(false)]]);

  drawings.taken();
  expect(sent.slice(2)).toEqual([[shapes(5), page(false)]]);
  drawings.taken();
  expect(sent.length).toBe(3);
  drawings.draw(shapes(6), page(false));
  expect(sent.length).toBe(4);
});

test("a jump in a drawing that was left out still happens", () => {
  const sent: [Shape[], Page?][] = [];
  const drawings = new Drawings((...drawing) => sent.push(drawing));
  drawings.draw(shapes(1), page(false));
  drawings.draw(shapes(2), page(false));
  drawings.draw(shapes(3), page(true));
  drawings.draw(shapes(4), page(false));
  drawings.taken();
  expect(sent[2]).toEqual([shapes(4), page(true)]);
  drawings.draw(shapes(5), page(false));
  drawings.taken();
  expect(sent[3]).toEqual([shapes(5), page(false)]);
});

test("a queued a11y update is preserved when coalesced with a later frame that omits a11y", () => {
  const sent: [Shape[], Page?][] = [];
  const drawings = new Drawings((...drawing) => sent.push(drawing));
  const a11y = [{ role: "button" as const, label: "Save", x: 10, y: 10, width: 60, height: 30 }];

  drawings.draw(shapes(1), page(false));
  drawings.draw(shapes(2), page(false));
  // Queued frame carries updated a11y nodes
  drawings.draw(shapes(3), { ...page(false), a11y });
  // Follow-up overlay/animation frame has unchanged a11y (omitted)
  drawings.draw(shapes(4), page(false));
  drawings.taken();

  expect(sent[2]?.[0]).toEqual(shapes(4));
  expect(sent[2]?.[1]?.a11y).toEqual(a11y);
});
