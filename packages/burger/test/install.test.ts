import { expect, test } from "bun:test";
import { join } from "node:path";
import { appName, built, burger, RunningApp, TestServer, waitFor } from "./app";
import { desktop } from "./desktop";

const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;

test.if(process.platform === "darwin")("an app installed from the .dmg updates itself without a restart", async () => {
  await using server = await TestServer.start();
  await burger("dmg");

  // Installs as a user does, but into a temporary folder instead of /Applications.
  const image = built(`${appName}.dmg`);
  const volume = join(server.directory, "volume");
  const installed = join(server.directory, `${appName}.app`);
  await Bun.$`hdiutil attach ${image} -nobrowse -readonly -mountpoint ${volume}`.quiet();
  try {
    expect((await Bun.$`readlink ${join(volume, "Applications")}`.text()).trim()).toBe("/Applications");
    await Bun.$`ditto ${join(volume, `${appName}.app`)} ${installed}`;
  } finally {
    await Bun.$`hdiutil detach ${volume}`.quiet();
  }

  await using app = await openInstalled(installed, server);
  await app.waitForColor(320, 240, ORANGE);
  await app.withoutRestart(async () => {
    await server.publish(`
      export function start({ window }) {
        window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${GREEN} }]);
      }
    `);
    await app.waitForColor(320, 240, GREEN);
  });
  await Bun.$`codesign --verify --strict ${installed}`;
}, 120_000);

/** Opens the app the way Finder does. */
async function openInstalled(path: string, server: TestServer): Promise<RunningApp> {
  const environment = Object.entries(server.appEnvironment).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
  await Bun.$`open -n ${environment} ${path}`;
  const executable = join(path, "Contents", "MacOS", appName);
  const pid = await waitFor("the app to start", async () => {
    const found = await Bun.$`pgrep -f ${executable}`.nothrow().text();
    return Number(found.trim()) || undefined;
  });
  const window = await waitFor("the window to open", () => desktop.findWindow(pid));
  return new RunningApp(pid, window);
}
