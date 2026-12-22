import { generateKeyPairSync } from "node:crypto";
import { beforeAll, expect, test } from "bun:test";
import { burger, RunningApp, TestServer, TRIAL_MS } from "./app";

const BACKGROUND = 0x14141a;
const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;
const BLUE = 0x3a7bff;

// These run against the compiled app, because updates have to work in production.
beforeAll(() => burger("build"), 120_000);

/** A version of the app that draws one square and does nothing else. */
const drawing = (color: number, { x = 220, y = 140 } = {}) => `
  export function start({ window }) {
    window.draw([{ x: ${x}, y: ${y}, width: 200, height: 200, color: ${color} }]);
  }
`;

test("an update changes the running app without a restart", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.waitForColor(320, 240, ORANGE);
  await app.withoutRestart(async () => {
    await server.publish(drawing(GREEN, { x: 20, y: 20 }));
    await app.waitForColor(120, 120, GREEN);
    await app.waitForColor(320, 300, BACKGROUND);
  });
}, 20_000);

test("many updates in a row all apply in the same window", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    for (let version = 0; version < 20; version++) {
      const color = version % 2 ? GREEN : BLUE;
      await server.publish(drawing(color));
      await app.waitForColor(320, 240, color);
    }
  });
}, 60_000);

test("state survives an update", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(`
      export function start({ window, state }) {
        state.color = ${BLUE};
        window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${GREEN} }]);
      }
    `);
    await app.waitForColor(320, 240, GREEN);
    await server.publish(`
      export function start({ window, state }) {
        window.draw([{ x: 220, y: 140, width: 200, height: 200, color: state.color }]);
      }
    `);
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("an update stops the version that it replaces", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(`
      export function start({ window }) {
        const draw = () => window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${BLUE} }]);
        const timer = setInterval(draw, 10);
        return () => clearInterval(timer);
      }
    `);
    await app.waitForColor(320, 240, BLUE);
    await server.publish(drawing(GREEN, { x: 20, y: 20 }));
    await app.waitForColor(120, 120, GREEN);
    // Long enough for the old timer to have drawn over the new version many times.
    await Bun.sleep(300);
    await app.waitForColor(120, 120, GREEN);
  });
}, 20_000);

test("an update that isn't valid code leaves the app running, and the next update applies", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await server.publish("export function start( {");
    await Bun.sleep(300);
    await app.waitForColor(320, 240, GREEN);
    await server.publish(drawing(BLUE));
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("an update that throws is replaced by the version before it", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await server.publish(`
      export function start({ window, state }) {
        window.draw([{ x: 20, y: 20, width: 200, height: 200, color: ${BLUE} }]);
        state.failed = true;
        throw new Error("This version is broken");
      }
    `);
    await Bun.sleep(300);
    await app.waitForColor(320, 240, GREEN);
    // Only passes if the broken version did run.
    await server.publish(`
      export function start({ window, state }) {
        window.draw([{ x: 220, y: 140, width: 200, height: 200, color: state.failed ? ${BLUE} : ${ORANGE} }]);
      }
    `);
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("an update that fails after it started is replaced by the version before it", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(`
      export function start({ window }) {
        window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${BLUE} }]);
        setTimeout(() => { throw new Error("This version is broken"); }, 300);
      }
    `);
    await app.waitForColor(320, 240, BLUE);
    await app.waitForColor(320, 240, ORANGE);
  });
}, 20_000);

test("an app that connects later gets the latest update", async () => {
  await using server = await TestServer.start();
  await server.publish(drawing(GREEN));
  await using app = await RunningApp.launch(server);
  await app.waitForColor(320, 240, GREEN);
}, 20_000);

test("a running app reconnects by itself when the server comes back", async () => {
  await using server = await TestServer.start();
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await server.stop();
    await Bun.sleep(1_000);
    await server.restart();
    await server.publish(drawing(BLUE));
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);

test("the app opens with its last update when the server can't be reached", async () => {
  await using server = await TestServer.start();
  {
    await using app = await RunningApp.launch(server);
    await server.publish(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
    await Bun.sleep(TRIAL_MS);
    await app.close();
  }
  await server.stop();
  await using app = await RunningApp.launch(server);
  await app.waitForColor(320, 240, GREEN);
}, 30_000);

test("an update that crashes the app is not started again, and the next one applies", async () => {
  await using server = await TestServer.start();
  {
    await using app = await RunningApp.launch(server);
    await server.publish("export function start() { process.kill(process.pid, 'SIGKILL'); }");
    await app.waitForExit();
  }
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await app.waitForColor(320, 240, ORANGE);
    // Long enough to connect and be sent the broken update again.
    await Bun.sleep(1_500);
    await server.publish(drawing(GREEN));
    await app.waitForColor(320, 240, GREEN);
  });
}, 30_000);

test("the server refuses an update that is signed with another key", async () => {
  await using server = await TestServer.start();
  const { privateKey } = generateKeyPairSync("ed25519");
  await expect(server.publish(drawing(GREEN), privateKey)).rejects.toThrow("signature is wrong");
}, 20_000);

test("the app ignores an update that is signed with another key, even if the server sends it", async () => {
  await using server = await TestServer.start();
  await server.stop();
  const attacker = generateKeyPairSync("ed25519");
  await server.restart(attacker.publicKey);
  await using app = await RunningApp.launch(server);
  await app.withoutRestart(async () => {
    await server.publish(drawing(GREEN), attacker.privateKey);
    await Bun.sleep(1_500);
    await app.waitForColor(320, 240, ORANGE);
    // Proves that the app was connected all along.
    await server.restart();
    await server.publish(drawing(BLUE));
    await app.waitForColor(320, 240, BLUE);
  });
}, 20_000);
