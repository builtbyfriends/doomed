// Each refresh of the display must get one new picture, also when changes don't come evenly.
import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { Pace } from "../src/window/pace";

const EVERY = 8;
const AT = 3;

beforeEach(() => void jest.useFakeTimers({ now: 0 }));
afterEach(() => void jest.useRealTimers());

function open({ drawing = 0, busy = 0 } = {}) {
  const shown: { change: number; at: number }[] = [];
  let change = 0;
  let extra = 0;
  const now = () => Date.now() + extra;
  const pace = new Pace(
    () => {
      if (busy-- > 0) return false;
      shown.push({ change, at: now() });
      extra += drawing;
      return true;
    },
    () => ({ at: AT, every: EVERY }),
    now,
  );
  return {
    shown,
    changeAt(times: number[], until: number) {
      for (let time = Date.now(); time <= until; time++) {
        for (const _ of times.filter((at) => at === time)) {
          change++;
          pace.request();
        }
        jest.advanceTimersByTime(1);
      }
    },
  };
}

const perRefresh = (shown: { at: number }[], from: number, count: number) =>
  Array.from({ length: count }, (_, index) => shown.filter(({ at }) => at >= from + index * EVERY && at < from + (index + 1) * EVERY).length);

test("a change after a pause shows at once", () => {
  const window = open();
  window.changeAt([100, 205], 300);
  expect(window.shown).toEqual([{ change: 1, at: 100 }, { change: 2, at: 205 }]);
});

test("changes that come early and late still give each refresh one picture", () => {
  const window = open();
  // Around the moment that one refresh ends and the next begins.
  const times = Array.from({ length: 50 }, (_, index) => 10 + index * EVERY + [0, 2, -1, 1, -2][index % 5]!);
  window.changeAt(times, 500);
  expect(perRefresh(window.shown, 10, 50).filter((count) => count !== 1)).toEqual([]);
  expect(window.shown.at(-1)!.change).toBe(50);
});

test("many changes in one refresh only show the first and the last", () => {
  const window = open();
  window.changeAt([101, 102, 103, 104, 105], 200);
  expect(window.shown.map(({ change }) => change)).toEqual([1, 5]);
});

test("a picture that isn't free yet shows as soon as it is", () => {
  const window = open({ busy: 3 });
  window.changeAt([100], 200);
  expect(window.shown).toEqual([{ change: 1, at: 103 }]);
});
