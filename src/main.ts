import * as app from "./app";
import { LiveApp } from "./live";
import { Updater, type BuildInfo } from "./updater";
import { openWindow } from "./window";

// Set by scripts/build.ts. Missing when the TypeScript runs directly.
declare const BUILD: BuildInfo;

const window = await openWindow({ title: "Square", width: 640, height: 480, background: 0x14141a });
const live = new LiveApp({ window, state: {} });

if (typeof BUILD === "undefined") {
  live.run(app);
  await window.run();
} else {
  const updater = new Updater(live, BUILD, app);
  await updater.start();
  await window.run();
  updater.close();
}

// The app may have left timers running, which would keep the program open without a window.
process.exit();
