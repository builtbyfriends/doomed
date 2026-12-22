import { parseArgs } from "node:util";
import * as app from "./app";
import { applyUpdates, LiveApp } from "./live";
import { openWindow } from "./window";

const { values } = parseArgs({ options: { updates: { type: "string" } } });

const window = await openWindow({ title: "Square", width: 640, height: 480, background: 0x14141a });
const live = new LiveApp(app, { window, state: {} });
if (values.updates) await applyUpdates(live, values.updates);

await window.run();
