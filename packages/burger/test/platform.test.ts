import { beforeAll, expect, test } from "bun:test";
import { burger, RunningApp, TestServer } from "./app";

const BACKGROUND = 0x14141a;
const ORANGE = 0xff5a36;

// Run this file on macOS, Linux and Windows: it opens a real window on whichever it runs on.
beforeAll(() => burger("build"), 120_000);

test(`opens a window on ${process.platform}`, async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  expect(app.window.title).toBe("Square");
}, 20_000);

test(`draws the square on ${process.platform}`, async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.waitForColor(320, 240, ORANGE);
  // Just inside and just outside two opposite corners.
  await app.waitForColor(223, 143, ORANGE);
  await app.waitForColor(416, 336, ORANGE);
  await app.waitForColor(216, 136, BACKGROUND);
  await app.waitForColor(424, 344, BACKGROUND);
}, 20_000);

test(`exits normally when the window is closed on ${process.platform}`, async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.close();
  expect(await app.waitForExit()).toBe(0);
}, 20_000);
