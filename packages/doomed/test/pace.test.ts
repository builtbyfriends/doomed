// Each refresh of the display must get one new picture, also when changes don't come evenly.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { Pace } from "@doomed/window/pace";

const EVERY = 8;

beforeEach(() => void jest.useFakeTimers({ now: 0 }));
afterEach(() => void jest.useRealTimers());

/** The display refreshes at 0, 8, 16 and so on. */
function open({ busy = 0 } = {}) {
  const shown: { change: number; at: number }[] = [];
  let change = 0;
  const pace = new Pace(
    () => {
      if (busy-- > 0) return false;
      shown.push({ change, at: Date.now() });
      return true;
    },
    () => ({ at: 0, every: EVERY }),
    () => Date.now(),
  );
  return {
    shown,
    changeAt(times: number[], until: number) {
      while (Date.now() <= until) {
        for (const _ of times.filter((at) => at === Date.now())) {
          change++;
          pace.request();
        }
        jest.advanceTimersByTime(1);
      }
    },
  };
}

test("a change after a pause shows at once", () => {
  const window = open();
  window.changeAt([100, 207], 300);
  expect(window.shown).toEqual([{ change: 1, at: 100 }, { change: 2, at: 207 }]);
});

test("changes that come early and late still give each refresh one picture", () => {
  // Wherever they come between two refreshes.
  for (let phase = 0; phase < EVERY; phase++) {
    jest.setSystemTime(0);
    const window = open();
    const times = Array.from({ length: 50 }, (_, index) => 80 + phase + index * EVERY + [0, 2, -1, 1, -2][index % 5]!);
    window.changeAt(times, 600);
    // Without the first few, which find the moment that works.
    const refreshes = window.shown.map(({ at }) => Math.floor(at / EVERY)).slice(5);
    expect(refreshes.filter((refresh, index) => index > 0 && refresh !== refreshes[index - 1]! + 1)).toEqual([]);
    expect(window.shown.at(-1)!.change).toBe(50);
  }
});

test("while something moves, no picture is drawn just before a refresh", () => {
  const window = open();
  window.changeAt(Array.from({ length: 200 }, (_, index) => 80 + index * 3), 700);
  expect(window.shown.slice(1).filter(({ at }) => at % EVERY > EVERY / 2 + 1)).toEqual([]);
});

test("a picture that isn't free yet shows as soon as it is", () => {
  const window = open({ busy: 3 });
  window.changeAt([100], 200);
  expect(window.shown).toEqual([{ change: 1, at: 103 }]);
});
