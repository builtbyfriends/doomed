import { expect, test } from "bun:test";
import { join } from "node:path";
import { Computer, RunningApp } from "./app";
import { desktop } from "./desktop";
import { APP_NAME, TestProject } from "./project";
import { waitFor } from "./wait";

const ORANGE = 0xff5a36;
const GREEN = 0x2fbf71;

const square = (color: number) => `
  import type { AppContext } from "doomed";
  export function start({ window }: AppContext) {
    window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);
  }
`;

test.if(process.platform === "darwin")("an app installed from the .dmg updates while it runs, without changing the .app", async () => {
  await using project = await TestProject.create(square(ORANGE), { command: "dmg" });
  await using computer = await Computer.create();

  // Installs as a user does, but into a temporary folder instead of /Applications.
  const volume = join(computer.home, "volume");
  const installed = join(computer.home, `${APP_NAME}.app`);
  await Bun.$`hdiutil attach ${project.built(`${APP_NAME}.dmg`)} -nobrowse -readonly -mountpoint ${volume}`.quiet();
  try {
    expect((await Bun.$`readlink ${join(volume, "Applications")}`.text()).trim()).toBe("/Applications");
    await Bun.$`ditto ${join(volume, `${APP_NAME}.app`)} ${installed}`;
  } finally {
    await Bun.$`hdiutil detach ${volume}`.quiet();
  }

  await using app = await openInstalled(installed, computer);
  await app.waitForColor(ORANGE);
  await app.withoutRestart(async () => {
    await project.publish(square(GREEN));
    await app.waitForColor(GREEN);
  });
  await Bun.$`codesign --verify --strict ${installed}`;
}, 120_000);

/** Opens the app the way Finder does, but without bringing it to the front. */
async function openInstalled(path: string, computer: Computer): Promise<RunningApp> {
  const environment = Object.entries(computer.environment).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
  await Bun.$`open -n -g ${environment} ${path}`;
  return waitFor("the window to open", async () => {
    // The app may have more than one process. The one with the window is the app to the user.
    const pids = await Bun.$`pgrep -f ${join(path, "Contents", "MacOS", APP_NAME)}`.nothrow().text();
    for (const pid of pids.trim().split("\n").map(Number)) {
      const window = pid ? desktop.findWindow(pid) : undefined;
      if (window) return new RunningApp(pid, window);
    }
  });
}
