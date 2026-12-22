import { beforeAll, expect, test } from "bun:test";
import { buildApp, RunningApp } from "./app";

const BACKGROUND = 0x14141a;
const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;
const BLUE = 0x3a7bff;

// These run against the compiled app, because updates have to work in production.
beforeAll(buildApp, 120_000);

/** A version of the app that draws one square and does nothing else. */
const drawing = (color: number, { x = 220, y = 140 } = {}) => `
  export function start({ window }) {
    window.drawSquare({ x: ${x}, y: ${y}, size: 200, color: ${color} });
  }
`;

test("an update changes the running app without a restart", async () => {
  await using app = await RunningApp.launch();
  await app.waitForColor(320, 240, ORANGE);
  await app.withoutRestart(async () => {
    await app.update(drawing(GREEN, { x: 20, y: 20 }));
    await app.waitForColor(120, 120, GREEN);
    await app.waitForColor(320, 300, BACKGROUND);
  });
}, 20_000);

test("many updates in a row all apply in the same window", async () => {
  await using app = await RunningApp.launch();
  await app.withoutRestart(async () => {
    for (let version = 0; version < 20; version++) {
      const color = version % 2 ? GREEN : BLUE;
      await app.update(drawing(color));
      await app.waitForColor(320, 240, color);
    }
  });
}, 60_000);

test("state survives an update", async () => {
  await using app = await RunningApp.launch();
  await app.withoutRestart(async () => {
    await app.update(`
      export function start({ window, state }) {
        state.color = ${BLUE};
        window.drawSquare({ x: 220, y: 140, size: 200, color: ${GREEN} });
      }
    `);
    await app.waitForColor(320, 240, GREEN);
    await app.update(`
      export function start({ window, state }) {
        window.drawSquare({ x: 220, y: 140, size: 200, color: state.color });
      }
    `);
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("an update stops the version that it replaces", async () => {
  await using app = await RunningApp.launch();
  await app.withoutRestart(async () => {
    await app.update(`
      export function start({ window }) {
        const draw = () => window.drawSquare({ x: 220, y: 140, size: 200, color: ${BLUE} });
        const timer = setInterval(draw, 10);
        return () => clearInterval(timer);
      }
    `);
    await app.waitForColor(320, 240, BLUE);
    await app.update(drawing(GREEN, { x: 20, y: 20 }));
    await app.waitForColor(120, 120, GREEN);
    // Long enough for the old timer to have drawn over the new version many times.
    await Bun.sleep(300);
    await app.waitForColor(120, 120, GREEN);
  });
}, 20_000);

test("a file that isn't valid code leaves the app running, and the next update applies", async () => {
  await using app = await RunningApp.launch();
  await app.withoutRestart(async () => {
    await app.update(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await app.updateWithRawFile("export function start( {");
    await Bun.sleep(300);
    await app.waitForColor(320, 240, GREEN);
    await app.update(drawing(BLUE));
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("an update that throws is replaced by the version before it", async () => {
  await using app = await RunningApp.launch();
  await app.withoutRestart(async () => {
    await app.update(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await app.update(`
      export function start({ window, state }) {
        window.drawSquare({ x: 20, y: 20, size: 200, color: ${BLUE} });
        state.failed = true;
        throw new Error("This version is broken");
      }
    `);
    await Bun.sleep(300);
    await app.waitForColor(320, 240, GREEN);
    // Only passes if the broken version did run.
    await app.update(`
      export function start({ window, state }) {
        window.drawSquare({ x: 220, y: 140, size: 200, color: state.failed ? ${BLUE} : ${ORANGE} });
      }
    `);
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("the app opens with the latest update", async () => {
  await using app = await RunningApp.launch({ update: drawing(GREEN) });
  await app.waitForColor(320, 240, GREEN);
}, 20_000);
