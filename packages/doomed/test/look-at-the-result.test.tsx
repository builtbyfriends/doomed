/** @jsxImportSource doomed */
// What an agent has to see if an app looks right: a picture on each platform, and an audit that finds a broken table.
import { expect, test } from "bun:test";
import { app, auditFrame, DataTable, feature, Stack, Surface as Box, Text, type Node } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { loadCairo } from "@doomed/window/cairo";
import { renderScreenshotBytes } from "@doomed/cli/agent/screenshot";

const ROWS = [["Ship the arena", "urgent", 5], ["Sync", "high", 13], ["Write the guide", "medium", 200]] as const;

function engineOf(content: () => Node) {
  const Demo = feature("demo", { state: {}, actions: {}, view: () => <Stack>{content()}</Stack> });
  return new Engine(app({ title: "Demo", features: [Demo], view: () => <Demo /> }));
}
function ragged(content: () => Node) {
  const engine = engineOf(content);
  const surface = new Surface({ metrics: estimatedMetrics, width: 700, height: 500, render: () => engine.render(() => {}, () => {}), draw() {}, copy() {} });
  return auditFrame(surface).filter(({ rule }) => rule === "ragged-columns");
}

test("the audit finds a table whose columns don't line up", () => {
  const table = (width?: "fill") => (
    <Box a11y={{ role: "grid" }} label="Tasks">
      <Stack>
        {ROWS.map((row) => (
          <Stack key={row[0]} direction="row">
            {row.map((cell) => <Stack key={String(cell)} width={width}><Text>{String(cell)}</Text></Stack>)}
          </Stack>
        ))}
      </Stack>
    </Box>
  );
  expect(ragged(() => table())).toMatchObject([{ severity: "error", label: "urgent" }]);
  expect(ragged(() => table("fill"))).toEqual([]);
});

test("the audit has nothing against DataTable, or against texts that just follow each other", () => {
  const columns = ["title", "priority", "points"].map((key) => ({ key, label: key, sortable: true }));
  const rows = ROWS.map(([title, priority, points]) => ({ id: title, title, priority, points }));
  expect(ragged(() => <DataTable id="t" label="Tasks" columns={columns} rows={rows} />)).toEqual([]);
  expect(ragged(() => ROWS.map(([title, priority]) => <Stack key={title} direction="row"><Text>{title}</Text><Text color="muted">{priority}</Text></Stack>))).toEqual([]);
});

const canDraw = process.platform === "darwin" || (process.platform === "linux" && loadCairo() !== undefined);

test.if(canDraw)("a picture of the app needs no window", async () => {
  const engine = engineOf(() => <Box color="accent"><Text>Hello ⌘K</Text></Box>);
  const config = { id: "demo", name: "Demo", entry: "app.tsx", window: { width: 320, height: 200 } } as Parameters<typeof renderScreenshotBytes>[1];
  const [light, dark, jpeg] = await Promise.all([renderScreenshotBytes(engine, config, false), renderScreenshotBytes(engine, config, true), renderScreenshotBytes(engine, config, false, "jpeg")]);
  expect(await new Bun.Image(light).metadata()).toMatchObject({ width: 640, height: 400, format: "png" });
  expect(await new Bun.Image(jpeg).metadata()).toMatchObject({ width: 640, height: 400, format: "jpeg" });
  expect(Buffer.from(light).equals(Buffer.from(dark))).toBe(false);
});
