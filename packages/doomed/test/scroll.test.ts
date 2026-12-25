// Each refresh must move the content about as far as the person did, whenever the events come.
import { expect, test } from "bun:test";
import { Scrolling, Swipe } from "@doomed/window/scroll";

const EVERY = 1000 / 120;
const STEP = 20;

/** Always the same numbers, from -1 to 1. */
function noise(seed = 1) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };
}

/** What each refresh scrolls while events come, and until nothing is left. */
function scroll(times: number[], arrives: (time: number) => number): number[] {
  const scrolling = new Scrolling();
  const events = times.map((at) => ({ at, arrives: arrives(at) }));
  const steps: number[] = [];
  for (let refresh = 1_000; events.length > 0 || scrolling.moving; refresh += EVERY) {
    while (events.length > 0 && events[0]!.arrives <= refresh) scrolling.add(STEP, events.shift()!.at, refresh, EVERY);
    if (scrolling.moving) steps.push(scrolling.step(refresh, EVERY));
  }
  return steps;
}
const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);
/** Without the start and the end. */
const middle = (steps: number[]) => steps.slice(4, steps.findLastIndex((step) => step !== 0) - 2);

test("each refresh moves the content, wherever the events are between two refreshes", () => {
  for (let offset = 0; offset < EVERY; offset += 0.5) {
    const random = noise();
    const times = Array.from({ length: 120 }, (_, index) => 1_000 + offset + index * EVERY);
    const steps = scroll(times, (time) => time + 0.8 + random() * 0.7);
    expect(sum(steps)).toBeCloseTo(120 * STEP);
    for (const step of middle(steps)) expect(Math.abs(step - STEP)).toBeLessThan(0.01);
  }
});

test("events that aren't in step with the display still move each refresh", () => {
  for (const between of [EVERY * (120 / 118), 1000 / 90, 1000 / 240]) {
    const times = Array.from({ length: 200 }, (_, index) => 1_000 + index * between);
    const steps = scroll(times, (time) => time + 0.5);
    expect(sum(steps)).toBeCloseTo(200 * STEP);
    expect(Math.min(...middle(steps))).toBeGreaterThan((STEP * EVERY) / between / 2);
  }
  const random = noise();
  let at = 1_000;
  const steps = scroll(Array.from({ length: 200 }, () => (at += 8.5 + random() * 4.5)), (time) => time + 0.5);
  expect(sum(steps)).toBeCloseTo(200 * STEP);
  expect(Math.min(...middle(steps))).toBeGreaterThan(0);
});

test("one step of a mouse wheel starts at the next refresh and ends soon", () => {
  const steps = scroll([1_003], (time) => time + 0.5).filter((step) => step !== 0);
  expect(sum(steps)).toBeCloseTo(STEP);
  expect(steps.length).toBeLessThanOrEqual(3);
  expect(steps[0]).toBeGreaterThan(0);
});

test("a click first scrolls all of the rest", () => {
  const scrolling = new Scrolling();
  for (let index = 0; index < 5; index++) scrolling.add(STEP, 1_000 + index * EVERY, 1_000 + index * EVERY, EVERY);
  const done = scrolling.step(1_000 + 4 * EVERY, EVERY);
  expect(done + scrolling.rest()).toBeCloseTo(5 * STEP);
  expect(scrolling.moving).toBe(false);
});

test("a swipe keeps its direction while the hand wobbles, until it really turns", () => {
  const swipe = new Swipe();
  const ways = (events: [by: number, byX: number][], from: number) => events.map(([by, byX], index) => swipe.isSideways(by, byX, from + index * EVERY));
  expect(ways([[0, 3], [1, 8], [-4, 2], [3, 0], [0, 5], [-3, 1]], 1_000)).toEqual(Array(6).fill(true));
  expect(ways(Array(8).fill([6, 0]), 1_050).at(-1)).toBe(false);
  // After a pause, it's another swipe.
  expect(ways([[0, 1]], 2_000)).toEqual([true]);
  expect(ways([[2, 1], [1, 2]], 3_000)).toEqual([false, false]);
});
