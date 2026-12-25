import { expect, test } from "bun:test";
import { Tidy } from "@doomed/ui/tidy";

test("garbage is collected in the pause after several pictures, not between them", async () => {
  const collected: number[] = [];
  const tidy = new Tidy(() => collected.push(performance.now()));
  let last = 0;
  for (let picture = 0; picture < 10; picture++) {
    last = performance.now();
    tidy.soon();
    await Bun.sleep(8);
  }
  expect(collected).toEqual([]);
  await Bun.sleep(100);
  expect(collected.length).toBe(1);
  expect(collected[0]! - last).toBeGreaterThan(30);

  // One more picture leaves too little garbage.
  tidy.soon();
  await Bun.sleep(100);
  expect(collected.length).toBe(1);

  for (let picture = 0; picture < 3; picture++) tidy.soon();
  tidy.stop();
  await Bun.sleep(100);
  expect(collected.length).toBe(1);
});
