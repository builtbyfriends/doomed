/** @jsxImportSource doomed */
// Exhaustive red-phase TDD specification for agent motion intelligence in Doomed:
//   1. Motion X-Ray visualization (chronophotography + extrema filmstrip + choreography telemetry)
//   2. Perceptual, attention-budget, interruption, and reduced-motion auditing (positive + negative controls)
//   3. Legible, physics-driven Agent Cursor in `doomed drive` (Fitts's Law, bell velocity, obstacle avoidance, tracking, drags)
//   4. Motion Taste Calibration Gallery & intent-calibrated design tokens
//
// Every test executes against Doomed's real Engine, Surface, Animator, Drive, CLI parser, and MCP server.
// Every negative assertion is paired with a positive control so naive/constant implementations cannot cheat.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseLine } from "@doomed/cli/agent/drive";
import { handleMcpRequest } from "@doomed/cli/mcp";
import { loadProject } from "@doomed/cli/project";
import {
  app,
  auditMotion,
  Canvas,
  feature,
  flag,
  Grid,
  Input,
  list,
  number,
  Press,
  rects,
  spring,
  Stack,
  Surface as Box,
  Text,
  text,
} from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Drive } from "@doomed/ui/inspect/drive";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import type { Area, Shape, TextLine } from "@doomed/window";

/** Parses PNG width & height directly from the 24-byte IHDR header. */
function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
  expect(bytes.byteLength).toBeGreaterThanOrEqual(24);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Creates an isolated temporary Doomed project for MCP motion inspection tests. */
async function withTempProject<T>(
  appSource: string,
  windowSize: { width: number; height: number },
  run: (project: Awaited<ReturnType<typeof loadProject>>, dir: string, parentDir: string) => Promise<T>,
): Promise<T> {
  const base = mkdtempSync(join(tmpdir(), "doomed-motion-tdd-"));
  const projDir = join(base, "proj");
  try {
    mkdirSync(join(projDir, "src"), { recursive: true });
    mkdirSync(join(projDir, "node_modules"), { recursive: true });
    symlinkSync(resolve(import.meta.dir, ".."), join(projDir, "node_modules/doomed"), "dir");
    writeFileSync(
      join(projDir, "doomed.config.ts"),
      `export default { id: "com.test.motion", name: "MotionTdd", version: "1.0.0", entry: "src/app.tsx", window: { width: ${windowSize.width}, height: ${windowSize.height} } };\n`,
    );
    writeFileSync(join(projDir, "src/app.tsx"), appSource);
    const project = await loadProject(projDir);
    return await run(project, projDir, base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

/** Finds a rendered Figma-style vector cursor arrow polygon (`Line` with fill) emitted by CursorOverlay/AgentCursor. */
function findAgentCursorTip(shapes: readonly Shape[]): { x: number; y: number } | undefined {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]!;
    if ("points" in s && s.fill !== undefined && s.points.length >= 12 && s.width <= 24 && s.height <= 24) {
      return { x: s.x, y: s.y };
    }
  }
  return undefined;
}

/** Finds the bounding box of a labeled interactive target on `surface`. */
function targetBox(surface: Surface, label: string): Area {
  surface.draw();
  const target = surface.targets().find((t) => String(t.element.props?.label ?? "") === label);
  if (!target) throw new Error(`Target "${label}" not found`);
  return { x: target.x, y: target.y, width: target.width, height: target.height };
}

function pointInBox(p: { x: number; y: number }, box: Area, pad = 0): boolean {
  return p.x >= box.x - pad && p.x <= box.x + box.width + pad && p.y >= box.y - pad && p.y <= box.y + box.height + pad;
}

// ============================================================================
// Suite 1: Motion X-Ray Visualization & Choreography Telemetry
// ============================================================================
describe("1. Motion X-Ray visualization (making temporal motion spatial for agents)", () => {
  const MOTION_LAB_SOURCE = `/** @jsxImportSource doomed */
import { app, Canvas, feature, flag, Grid, number, Press, rects, spring, Stack, Surface, Text } from "doomed";

const MotionLab = feature("lab", {
  state: {
    noopCount: number(0),
    calmMoved: flag(false),
    chaotic: flag(false),
    showGhost: flag(true),
    jellyActive: flag(false),
    jellyMs: number(0),
  },
  actions: {
    noop: { run: (s) => { s.noopCount++; } },
    toggleCalm: { run: (s) => { s.calmMoved = !s.calmMoved; s.showGhost = !s.showGhost; } },
    toggleChaos: { run: (s) => { s.chaotic = !s.chaotic; } },
    launchJelly: { run: (s) => { s.jellyActive = true; s.jellyMs = 0; } },
  },
  timers: {
    jellyTick: {
      every: (s) => (s.jellyActive && s.jellyMs < 1400 ? "frame" : null),
      run: (s) => { s.jellyMs += 16; },
    },
  },
  view(s, a) {
    const calmIds = ["row-1", "row-2", "row-3", "row-4", "row-5"];
    const chaosOrder = s.chaotic
      ? ["c-6", "c-4", "c-2", "c-5", "c-1", "c-3"]
      : ["c-1", "c-2", "c-3", "c-4", "c-5", "c-6"];
    const jellyX = s.jellyActive ? spring(10, 200, s.jellyMs, 420, 4) : 10;
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="sm">
          <Press label="Noop" onPress={() => a.noop()} />
          <Press label="Calm Shift" onPress={() => a.toggleCalm()} />
          <Press label="Chaos Scatter" onPress={() => a.toggleChaos()} />
          <Press label="Jelly" onPress={() => a.launchJelly()} />
        </Stack>
        {s.showGhost && (
          <Surface key="leaving-chip" motion="spatial" color="warning" padding="xs">
            <Text>Leaving Chip</Text>
          </Surface>
        )}
        {s.calmMoved && (
          <Surface key="inserted-header" motion="spatial" color="info">
            <Text>Inserted Banner</Text>
          </Surface>
        )}
        <Stack gap="xs">
          {calmIds.map((id) => (
            <Surface key={id} motion="spatial" padding="xs">
              <Text>{id}</Text>
            </Surface>
          ))}
        </Stack>
        <Grid columns={3} gap="sm">
          {chaosOrder.map((id) => (
            <Surface key={id} motion="spatial" padding="md">
              <Text>{id}</Text>
            </Surface>
          ))}
        </Grid>
        <Canvas label="JellyCanvas" width={260} height={48} shapes={[rects(1).add(jellyX, 8, 32, 28, "accent")]} />
      </Stack>
    );
  },
});

export default app({ title: "MotionLab", features: [MotionLab], view: () => <MotionLab /> });
`;

  test.if(process.platform === "darwin")(
    "MCP exposes doomed_motion returning a deterministic composite X-Ray PNG distinct from static shot, plus accurate kinematic JSON & Markdown narrative",
    async () => {
      await withTempProject(MOTION_LAB_SOURCE, { width: 520, height: 480 }, async (project) => {
        const listed = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { mode: "full" })) as any;
        const toolNames: string[] = listed.result.tools.map((t: any) => t.name);
        expect(toolNames).toContain("doomed_motion");

        await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
        await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "doomed_press", arguments: { label: "Calm Shift" } },
        });

        const shotRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "doomed_shot", arguments: { format: "png" } },
        })) as any;
        const shotBytes = Buffer.from(shotRes.result.content[0].data, "base64");

        const res1 = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { format: "png", json: true } },
        })) as any;
        const res2 = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { format: "png", json: true } },
        })) as any;

        expect(res1.result.isError).toBeUndefined();
        const img1 = res1.result.content.find((c: any) => c.type === "image");
        const img2 = res2.result.content.find((c: any) => c.type === "image");
        const txt1 = res1.result.content.find((c: any) => c.type === "text");
        const txt2 = res2.result.content.find((c: any) => c.type === "text");
        expect(img1).toBeDefined();
        expect(img1.mimeType).toBe("image/png");

        const pngBytes = Buffer.from(img1.data, "base64");
        const dims = pngDimensions(pngBytes);
        expect(pngBytes.byteLength).toBeGreaterThan(4_000);
        // Must pack chronophotographic trail overlay + extrema-sampled filmstrip (larger than raw static shot)
        expect(dims.width > 520 || dims.height > 480).toBe(true);
        expect(Buffer.compare(pngBytes, shotBytes)).not.toBe(0);
        // Virtual-clock rendering and kinematics must be 100% deterministic across calls
        expect(img1.data).toBe(img2.data);
        expect(txt1.text).toBe(txt2.text);

        const report = JSON.parse(txt1.text);
        expect(Array.isArray(report.movers)).toBe(true);
        // Must capture entering banner, exiting ghost chip, AND moving list rows
        const kinds = new Set(report.movers.map((m: any) => m.kind));
        expect(kinds.has("move")).toBe(true);
        expect(kinds.has("enter")).toBe(true);
        expect(kinds.has("exit")).toBe(true);

        const rowMover = report.movers.find((m: any) => String(m.id).includes("row-1"));
        expect(rowMover).toBeDefined();
        expect(rowMover.travelPx).toBeGreaterThan(5);
        expect(rowMover.travelPx).toBeLessThan(200);
        expect(rowMover.peakSpeedPxPerSec).toBeGreaterThan(0);
        expect(rowMover.settleMs).toBeGreaterThan(60);
        expect(rowMover.settleMs).toBeLessThan(1_000);
        expect(Number.isFinite(rowMover.overshootRatio)).toBe(true);
        expect(Number.isFinite(rowMover.smoothness)).toBe(true);

        // Extrema-sampled timestamps must be strictly increasing from 0ms through settle
        const ts: number[] = report.scene.keyframeTimestampsMs;
        expect(Array.isArray(ts)).toBe(true);
        expect(ts.length).toBeGreaterThanOrEqual(4);
        expect(ts[0]).toBe(0);
        for (let i = 1; i < ts.length; i++) expect(ts[i]!).toBeGreaterThan(ts[i - 1]!);
        expect(report.reducedMotion.spatialDisplacementPx).toBe(0);

        // Human/agent-readable Markdown narrative mode (`json: false`)
        const mdRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { json: false, includeImage: false } },
        })) as any;
        expect(mdRes.result.isError).toBeUndefined();
        const mdText: string = mdRes.result.content.find((c: any) => c.type === "text").text;
        expect(mdText).toMatch(/row-1/i);
        expect(mdText).toMatch(/entropy|cluster|calm|settle/i);
      });
    },
  );

  test("doomed_motion quantitatively separates static no-ops, calm coherent shifts, and chaotic multi-direction scatter (including historical --at ticks)", async () => {
    await withTempProject(MOTION_LAB_SOURCE, { width: 520, height: 480 }, async (project) => {
      await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });

      // Step 1: No-op state change (nothing moves visually)
      await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_press", arguments: { label: "Noop" } } });
      const staticRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { json: true, includeImage: false } },
      })) as any;
      expect(staticRes.result.isError).toBeUndefined();
      const staticRep = JSON.parse(staticRes.result.content.find((c: any) => c.type === "text").text);
      expect(staticRep.movers.filter((m: any) => m.kind === "move")).toEqual([]);
      expect(staticRep.scene.directionalEntropy).toBe(0);
      expect(staticRep.scene.commonFateClusters).toBe(0);
      expect(staticRep.scene.pathCrossings).toBe(0);

      // Step 2: Calm coherent downward list shift
      await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "doomed_press", arguments: { label: "Calm Shift" } },
      });
      const calmRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { json: true, includeImage: false } },
      })) as any;
      expect(calmRes.result.isError).toBeUndefined();
      const calm = JSON.parse(calmRes.result.content.find((c: any) => c.type === "text").text);

      // Step 3: Chaotic 6-card opposing scatter across the 3x2 grid
      await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "doomed_press", arguments: { label: "Chaos Scatter" } },
      });
      const chaosRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { json: true, includeImage: false } },
      })) as any;
      expect(chaosRes.result.isError).toBeUndefined();
      const chaos = JSON.parse(chaosRes.result.content.find((c: any) => c.type === "text").text);

      expect(calm.scene.directionalEntropy).toBeLessThan(0.6);
      expect(calm.scene.commonFateClusters).toBeLessThanOrEqual(2);
      expect(calm.scene.pathCrossings).toBe(0);

      expect(chaos.scene.directionalEntropy).toBeGreaterThan(calm.scene.directionalEntropy + 0.7);
      expect(chaos.scene.commonFateClusters).toBeGreaterThanOrEqual(4);
      expect(chaos.scene.pathCrossings).toBeGreaterThan(0);

      // Historical `--at 2` must reproduce Step 2 (calm shift), not Step 3 (chaos)!
      const historicalRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { at: 2, json: true, includeImage: false } },
      })) as any;
      expect(historicalRes.result.isError).toBeUndefined();
      const historical = JSON.parse(historicalRes.result.content.find((c: any) => c.type === "text").text);
      expect(historical.scene.pathCrossings).toBe(0);
      expect(historical.scene.directionalEntropy).toBeCloseTo(calm.scene.directionalEntropy, 3);
    });
  });

  test.if(process.platform === "darwin")(
    "doomed_motion honors light/dark themes, saves inside project directory, and blocks path traversal",
    async () => {
      await withTempProject(MOTION_LAB_SOURCE, { width: 520, height: 480 }, async (project, projDir, parentDir) => {
        await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
        await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "doomed_press", arguments: { label: "Calm Shift" } },
        });

        const safeOut = join(projDir, "dist", "xray-dark.png");
        mkdirSync(join(projDir, "dist"), { recursive: true });
        const lightRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { theme: "light", format: "png" } },
        })) as any;
        const darkRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { theme: "dark", format: "png", file: safeOut } },
        })) as any;

        expect(lightRes.result.isError).toBeUndefined();
        expect(darkRes.result.isError).toBeUndefined();
        const lightData = lightRes.result.content.find((c: any) => c.type === "image").data;
        const darkData = darkRes.result.content.find((c: any) => c.type === "image").data;
        expect(lightData).not.toBe(darkData);
        expect(existsSync(safeOut)).toBe(true);
        expect(pngDimensions(readFileSync(safeOut)).width).toBeGreaterThan(100);

        // Path traversal must be rejected
        const escaped = join(parentDir, "escaped-xray.png");
        const badRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "doomed_motion", arguments: { file: "../escaped-xray.png" } },
        })) as any;
        expect(badRes.result.isError).toBe(true);
        expect(existsSync(escaped)).toBe(false);
      });
    },
  );

  test("doomed_motion smoothness metric (SPARC/LDLJ) ranks well-damped springs strictly smoother than ringing jelly springs", async () => {
    await withTempProject(MOTION_LAB_SOURCE, { width: 520, height: 480 }, async (project) => {
      await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
      await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "doomed_press", arguments: { label: "Calm Shift" } },
      });
      const smoothRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { json: true, includeImage: false } },
      })) as any;
      expect(smoothRes.result.isError).toBeUndefined();
      const smoothRep = JSON.parse(smoothRes.result.content.find((c: any) => c.type === "text").text);

      await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "doomed_press", arguments: { label: "Jelly" } },
      });
      const jellyRes = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "doomed_motion", arguments: { json: true, includeImage: false } },
      })) as any;
      expect(jellyRes.result.isError).toBeUndefined();
      const jellyRep = JSON.parse(jellyRes.result.content.find((c: any) => c.type === "text").text);

      const cleanMover = smoothRep.movers.find((m: any) => String(m.id).includes("row-1"));
      const jellyMover = jellyRep.movers.find((m: any) => String(m.id).includes("JellyCanvas"));
      expect(cleanMover).toBeDefined();
      expect(jellyMover).toBeDefined();
      // SPARC / LDLJ smoothness is closer to 0 (higher, less negative) for clean motion than ringing oscillation
      expect(cleanMover.smoothness).toBeGreaterThan(jellyMover.smoothness);
      expect(jellyMover.overshootRatio).toBeGreaterThan(0.3);
      expect(cleanMover.overshootRatio).toBeLessThan(0.15);
    });
  });
});

// ============================================================================
// Suite 2: Perceptual, Attention-Budget, Interruption & Reduced-Motion Audits
// ============================================================================
describe("2. Perceptual & interruption auditing in auditMotion (beyond naive thresholds)", () => {
  test("auditMotion flags chaotic multi-direction scatter AND giant viewport overload, while passing calm coherent group shifts", () => {
    const Demo = feature("choreography", {
      state: { calmShift: flag(false), scattered: flag(false), giantMoved: flag(false) },
      actions: {
        shiftCalm: { run: (s) => { s.calmShift = !s.calmShift; } },
        scatter: { run: (s) => { s.scattered = !s.scattered; } },
        moveGiant: { run: (s) => { s.giantMoved = !s.giantMoved; } },
      },
      view(s) {
        const rows = ["r1", "r2", "r3", "r4", "r5", "r6"];
        const grid = s.scattered ? ["g6", "g4", "g2", "g5", "g1", "g3"] : ["g1", "g2", "g3", "g4", "g5", "g6"];
        return (
          <Stack gap="sm">
            {s.calmShift && (
              <Box key="banner" motion="spatial" color="info">
                <Text>Inserted</Text>
              </Box>
            )}
            <Stack gap="xs">
              {rows.map((id) => (
                <Box key={id} motion="spatial" padding="xs">
                  <Text>{id}</Text>
                </Box>
              ))}
            </Stack>
            <Grid columns={3} gap="sm">
              {grid.map((id) => (
                <Box key={id} motion="spatial" padding="md">
                  <Text>{id}</Text>
                </Box>
              ))}
            </Grid>
            {s.giantMoved && (
              <Box key="giant-spacer" color="surfaceLow" padding="md">
                <Stack gap="lg">
                  <Text>Big offset 1</Text>
                  <Text>Big offset 2</Text>
                </Stack>
              </Box>
            )}
            <Box key="giant-panel" motion="spatial" color="surfaceHigh" padding="md">
              <Stack gap="xl">
                <Text size="xl">Huge Panel Line 1</Text>
                <Text size="xl">Huge Panel Line 2</Text>
                <Text size="xl">Huge Panel Line 3</Text>
                <Text size="xl">Huge Panel Line 4</Text>
              </Stack>
            </Box>
          </Stack>
        );
      },
    });

    const engine = new Engine(app({ title: "Choreography", features: [Demo], view: () => <Demo /> }));
    const runAction = (name: string) => void engine.apply({ type: "action", name, input: {}, by: "person", at: 0, seed: 1 });
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: 520,
      height: 520,
      animate: true,
      render: () => engine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      const chaosRules = new Set(["motion-overload", "motion-chaos", "motion-crossing"]);
      // Positive control: coherent downward shift of 6 rows has low entropy and 0 crossings
      const calmFindings = auditMotion(surface, () => runAction("choreography.shiftCalm"));
      expect(calmFindings.filter((f) => chaosRules.has(f.rule as string))).toEqual([]);

      // Negative case A: 6-way multi-direction grid scatter with mid-flight crossings
      const scatterFindings = auditMotion(surface, () => runAction("choreography.scatter"));
      expect(scatterFindings.some((f) => (f.rule as string) === "motion-chaos" || (f.rule as string) === "motion-crossing")).toBe(true);

      // Negative case B: huge panel moving across a large fraction of the viewport (vestibular overload)
      const giantFindings = auditMotion(surface, () => runAction("choreography.moveGiant"));
      expect(giantFindings.some((f) => (f.rule as string) === "motion-overload")).toBe(true);
    } finally {
      surface.close();
    }
  });

  test("auditMotion catches jelly-bounce overshoot while passing well-damped springs", () => {
    const Springs = feature("springs", {
      state: { mode: text("idle"), elapsedMs: number(0) },
      actions: {
        launchJelly: { run: (s) => { s.mode = "jelly"; s.elapsedMs = 0; } },
        launchCrisp: { run: (s) => { s.mode = "crisp"; s.elapsedMs = 0; } },
      },
      timers: {
        step: {
          every: (s) => (s.mode !== "idle" && s.elapsedMs < 1_600 ? "frame" : null),
          run: (s) => { s.elapsedMs += 16; },
        },
      },
      view(s) {
        const x =
          s.mode === "jelly"
            ? spring(20, 180, s.elapsedMs, 400, 4) // wild ringing >35% overshoot
            : s.mode === "crisp"
              ? spring(20, 180, s.elapsedMs, 400, 38) // near-critically damped, <2% overshoot
              : 20;
        return <Canvas label="SpringBox" width={320} height={80} shapes={[rects(1).add(x, 20, 48, 36, "accent")]} />;
      },
    });

    const runCase = (action: "springs.launchCrisp" | "springs.launchJelly") => {
      const engine = new Engine(app({ title: "Springs", features: [Springs], view: () => <Springs /> }));
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: 400,
        height: 160,
        animate: true,
        render: () => engine.render(() => {}),
        draw() {},
        copy() {},
      });
      try {
        return auditMotion(
          surface,
          () => void engine.apply({ type: "action", name: action, input: {}, by: "person", at: 0, seed: 1 }),
          { onStep: (dtMs: number) => engine.apply({ type: "timer", name: "springs.step", at: dtMs, seed: 1 }) } as any,
        );
      } finally {
        surface.close();
      }
    };

    // Positive control: clean critically-damped spring passes with zero overshoot findings
    const crispFindings = runCase("springs.launchCrisp");
    expect(crispFindings.filter((f) => (f.rule as string) === "motion-excessive-overshoot")).toEqual([]);

    // Negative test: under-damped jelly spring must be flagged
    const jellyFindings = runCase("springs.launchJelly");
    expect(jellyFindings.some((f) => (f.rule as string) === "motion-excessive-overshoot")).toBe(true);
  });

  test("auditMotion enforces utility-frequency responsiveness (flags sluggish gentle springs on repeat inputs, passes crisp effects/none)", () => {
    const Search = feature("search", {
      state: { query: text(""), slow: flag(false) },
      actions: {
        typeFast: { input: { q: text() }, run: (s, { q }) => { s.slow = false; s.query = q; } },
        typeSlow: { input: { q: text() }, run: (s, { q }) => { s.slow = true; s.query = q; } },
      },
      view(s, a) {
        return (
          <Stack gap="sm">
            <Input label="Filter" value={s.query} onChange={(q) => a.typeFast({ q })} />
            {s.query.length > 0 && (
              <Box key="results" motion={s.slow ? "gentle" : "effects"}>
                <Text>{`Results for ${s.query}`}</Text>
              </Box>
            )}
          </Stack>
        );
      },
    });

    const runFilter = (action: "search.typeFast" | "search.typeSlow") => {
      const engine = new Engine(app({ title: "Search", features: [Search], view: () => <Search /> }));
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: 420,
        height: 220,
        animate: true,
        render: () => engine.render(() => {}),
        draw() {},
        copy() {},
      });
      try {
        return auditMotion(
          surface,
          () => void engine.apply({ type: "action", name: action, input: { q: "mug" }, by: "person", at: 0, seed: 1 }),
          { interactionFrequency: "repeat" } as any,
        );
      } finally {
        surface.close();
      }
    };

    // Positive control: fast effects-only fade passes repeat utility budget
    expect(runFilter("search.typeFast").filter((f) => (f.rule as string) === "motion-sluggish-utility")).toEqual([]);
    // Negative test: slow `gentle` spring on a repeat keystroke is flagged
    expect(runFilter("search.typeSlow").some((f) => (f.rule as string) === "motion-sluggish-utility")).toBe(true);
  });

  test("auditMotion verifies mid-flight interruption continuity (passes inertialized Animator, flags discontinuous velocity-reversal kinks)", () => {
    // Case A (Positive control): Doomed's built-in velocity-preserving inertialized spring
    const Good = feature("goodInt", {
      state: { flipped: flag(false) },
      actions: { toggle: { run: (s) => { s.flipped = !s.flipped; } } },
      view: (s) => (
        <Stack gap="sm">
          {!s.flipped && <Box key="card" motion="spatial"><Text>Card</Text></Box>}
          <Box color="surfaceLow"><Text>Spacer</Text></Box>
          {s.flipped && <Box key="card" motion="spatial"><Text>Card</Text></Box>}
        </Stack>
      ),
    });
    const goodEngine = new Engine(app({ title: "GoodInt", features: [Good], view: () => <Good /> }));
    const goodToggle = () => void goodEngine.apply({ type: "action", name: "goodInt.toggle", input: {}, by: "person", at: 0, seed: 1 });
    const goodSurface = new Surface({
      metrics: estimatedMetrics,
      width: 420,
      height: 260,
      animate: true,
      render: () => goodEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      const goodFindings = auditMotion(goodSurface, goodToggle, { interrupt: { atMs: 80, trigger: goodToggle } } as any);
      expect(goodFindings.filter((f) => (f.rule as string) === "motion-interruption-kink")).toEqual([]);
    } finally {
      goodSurface.close();
    }

    // Case B (Negative test): non-inertialized imperative animation that snaps backward discontinuously when interrupted
    const Bad = feature("badInt", {
      state: { forward: flag(false), ticks: number(0) },
      actions: { toggle: { run: (s) => { s.forward = !s.forward; s.ticks = 0; } } },
      timers: {
        step: {
          every: (s) => (s.ticks < 20 ? "frame" : null),
          run: (s) => { s.ticks++; },
        },
      },
      view(s) {
        // Snaps instantaneously to opposite velocity / position when flipped mid-flight!
        const x = s.forward ? Math.min(220, 20 + s.ticks * 12) : Math.max(20, 220 - s.ticks * 12);
        return <Canvas label="SnapBar" width={300} height={80} shapes={[rects(1).add(x, 20, 48, 32, "danger")]} />;
      },
    });
    const badEngine = new Engine(app({ title: "BadInt", features: [Bad], view: () => <Bad /> }));
    const badToggle = () => void badEngine.apply({ type: "action", name: "badInt.toggle", input: {}, by: "person", at: 0, seed: 1 });
    const badSurface = new Surface({
      metrics: estimatedMetrics,
      width: 420,
      height: 200,
      animate: true,
      render: () => badEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      const badFindings = auditMotion(badSurface, badToggle, {
        interrupt: { atMs: 80, trigger: badToggle },
        onStep: (dtMs: number) => badEngine.apply({ type: "timer", name: "badInt.step", at: dtMs, seed: 1 }),
      } as any);
      expect(badFindings.some((f) => (f.rule as string) === "motion-interruption-kink")).toBe(true);
    } finally {
      badSurface.close();
    }
  });

  test("auditMotion verifies reduced-motion parity (passes built-in cross-fades, flags spatial animations that ignore reducedMotion)", () => {
    // Positive control: built-in motion="spatial" honors reducedMotion=true automatically
    const BuiltIn = feature("rmGood", {
      state: { open: flag(false) },
      actions: { toggle: { run: (s) => { s.open = !s.open; } } },
      view: (s) => (
        <Stack gap="sm">
          {s.open && <Box key="panel" motion="spatial"><Text>Panel</Text></Box>}
          <Box key="footer" motion="spatial"><Text>Footer</Text></Box>
        </Stack>
      ),
    });
    const goodEngine = new Engine(app({ title: "RmGood", features: [BuiltIn], view: () => <BuiltIn /> }));
    const goodSurface = new Surface({
      metrics: estimatedMetrics,
      width: 400,
      height: 240,
      animate: true,
      reducedMotion: true,
      render: () => goodEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      const goodFindings = auditMotion(
        goodSurface,
        () => void goodEngine.apply({ type: "action", name: "rmGood.toggle", input: {}, by: "person", at: 0, seed: 1 }),
        { checkReducedMotion: true } as any,
      );
      expect(goodFindings.filter((f) => (f.rule as string) === "motion-reduced-motion-violation")).toEqual([]);
    } finally {
      goodSurface.close();
    }

    // Negative test: imperative Canvas animation keeps translating 200px under reducedMotion=true
    const Violator = feature("rmBad", {
      state: { active: flag(false), ticks: number(0) },
      actions: { go: { run: (s) => { s.active = true; s.ticks = 0; } } },
      timers: {
        step: {
          every: (s) => (s.active && s.ticks < 16 ? "frame" : null),
          run: (s) => { s.ticks++; },
        },
      },
      view: (s) => {
        const x = s.active ? 20 + s.ticks * 12 : 20;
        return <Canvas label="IgnoreRM" width={300} height={80} shapes={[rects(1).add(x, 20, 60, 40, "danger")]} />;
      },
    });
    const badEngine = new Engine(app({ title: "RmBad", features: [Violator], view: () => <Violator /> }));
    const badSurface = new Surface({
      metrics: estimatedMetrics,
      width: 400,
      height: 200,
      animate: true,
      reducedMotion: true,
      render: () => badEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      const badFindings = auditMotion(
        badSurface,
        () => void badEngine.apply({ type: "action", name: "rmBad.go", input: {}, by: "person", at: 0, seed: 1 }),
        {
          checkReducedMotion: true,
          onStep: (dtMs: number) => badEngine.apply({ type: "timer", name: "rmBad.step", at: dtMs, seed: 1 }),
        } as any,
      );
      expect(badFindings.some((f) => (f.rule as string) === "motion-reduced-motion-violation")).toBe(true);
    } finally {
      badSurface.close();
    }
  });

  test("MCP doomed_audit with motion: true surfaces perceptual chaos/crossing findings on chaotic ticks and passes calm ticks", async () => {
    const AUDIT_APP = `/** @jsxImportSource doomed */
import { app, feature, flag, Grid, Press, Stack, Surface, Text } from "doomed";
const Demo = feature("demo", {
  state: { calm: flag(false), chaos: flag(false) },
  actions: {
    calm: { run: (s) => { s.calm = !s.calm; } },
    chaos: { run: (s) => { s.chaos = !s.chaos; } },
  },
  view(s, a) {
    const grid = s.chaos ? ["g6", "g4", "g2", "g5", "g1", "g3"] : ["g1", "g2", "g3", "g4", "g5", "g6"];
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="sm">
          <Press label="Calm" onPress={() => a.calm()} />
          <Press label="Chaos" onPress={() => a.chaos()} />
        </Stack>
        {s.calm && <Surface key="note" motion="spatial"><Text>Note</Text></Surface>}
        <Surface key="row" motion="spatial"><Text>Row</Text></Surface>
        <Grid columns={3} gap="sm">
          {grid.map((id) => <Surface key={id} motion="spatial" padding="md"><Text>{id}</Text></Surface>)}
        </Grid>
      </Stack>
    );
  },
});
export default app({ title: "AuditMotion", features: [Demo], view: () => <Demo /> });
`;
    await withTempProject(AUDIT_APP, { width: 520, height: 420 }, async (project) => {
      await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
      await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_press", arguments: { label: "Calm" } } });
      const calmAudit = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "doomed_audit", arguments: { motion: true, json: true } },
      })) as any;
      const calmPayload = JSON.parse(calmAudit.result.content[0].text);
      const chaosRules = new Set(["motion-overload", "motion-chaos", "motion-crossing"]);
      expect(calmPayload.findings.filter((f: any) => chaosRules.has(f.rule))).toEqual([]);

      await handleMcpRequest(project, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "doomed_press", arguments: { label: "Chaos" } } });
      const chaosAudit = (await handleMcpRequest(project, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "doomed_audit", arguments: { motion: true, json: true } },
      })) as any;
      const chaosPayload = JSON.parse(chaosAudit.result.content[0].text);
      expect(chaosPayload.findings.some((f: any) => chaosRules.has(f.rule))).toBe(true);
    });
  });
});

// ============================================================================
// Suite 3: Legible, Physics-Driven Agent Cursor in `doomed drive`
// ============================================================================
describe("3. Legible, physics-driven Agent Cursor in doomed drive (moving a mouse A -> B)", () => {
  function openPointerArena() {
    let clock = 0;
    const frameLog: { atMs: number; cursor?: { x: number; y: number }; shapes: Shape[] }[] = [];
    const hoveredLabels: string[] = [];

    const Arena = feature("arena", {
      state: {
        pressed: list(text()),
        shifted: flag(false),
        stroke: list(number()),
      },
      actions: {
        hit: { input: { label: text() }, run: (s, { label }) => { s.pressed.push(label); } },
        shiftTarget: { run: (s) => { s.shifted = !s.shifted; } },
        dragStart: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.stroke = [x, y]; } },
        dragMove: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.stroke.push(x, y); } },
      },
      view(s, a) {
        return (
          <Stack gap="lg">
            {/* Corridor test: Start -> Destination passes directly across Distractor if moving in a straight line */}
            <Stack direction="row" spread>
              <Press label="Start" onPress={() => a.hit({ label: "Start" })} />
              <Press label="Distractor" onPress={() => a.hit({ label: "Distractor" })} />
              <Press label="Destination" onPress={() => a.hit({ label: "Destination" })} />
            </Stack>

            {/* Disambiguation test: identical labels in distinct labeled groups */}
            <Stack direction="row" gap="md">
              <Box label="Row 1" padding="xs">
                <Press label="Add" onPress={() => a.hit({ label: "Add:Row1" })} />
              </Box>
              <Box label="Row 2" padding="xs">
                <Press label="Add" onPress={() => a.hit({ label: "Add:Row2" })} />
              </Box>
            </Stack>

            {/* Moving target interception test */}
            {s.shifted && (
              <Box key="spacer" motion="spatial" padding="md">
                <Stack gap="lg">
                  <Text>Pushed down row 1</Text>
                  <Text>Pushed down row 2</Text>
                  <Text>Pushed down row 3</Text>
                </Stack>
              </Box>
            )}
            <Box key="moving-box" motion="spatial">
              <Press label="Moving Target" onPress={() => a.hit({ label: "Moving Target" })} />
            </Box>

            {/* Continuous drag Canvas */}
            <Canvas
              label="Sketch"
              width={260}
              height={120}
              shapes={[{ points: s.stroke, color: "accent" }]}
              onStart={a.dragStart}
              onMove={a.dragMove}
            />
          </Stack>
        );
      },
    });

    const arenaApp = app({ title: "Arena", features: [Arena], view: () => <Arena /> });
    const engine = new Engine(arenaApp);
    const apply = (name: string, input: any, by: string) => {
      drive.saw(engine.apply({ type: "action", name, input, by, at: clock, seed: 1 }));
      surface.changed();
    };
    const act = (name: string, input: any) => apply(name, input, drive.isActing ? "agent" : "person");
    const surface: Surface = new Surface({
      metrics: estimatedMetrics,
      width: 640,
      height: 560,
      animate: true,
      cursorThrottleMs: 0,
      onPointer: (pt) => {
        if (pt?.anchor?.name) hoveredLabels.push(pt.anchor.name);
      },
      render: () => engine.render(act),
      draw: (shapes) => {
        frameLog.push({ atMs: performance.now(), cursor: findAgentCursorTip(shapes), shapes });
      },
      copy() {},
    });
    const drive: Drive = new Drive(engine, surface, (name, input) => apply(name, input, "agent"));
    surface.draw();
    return { engine, surface, drive, frameLog, hoveredLabels };
  }

  test("drive move glides a visible Agent Cursor with bell-shaped velocity, efficient curved path, accurate landing, and 0% idle redraws", async () => {
    const { surface, drive, frameLog } = openPointerArena();
    try {
      const r0 = await drive.run({ command: "move", args: ["Start"], pace: 1 });
      expect(r0.failed).toBeFalsy();

      frameLog.length = 0;
      const r1 = await drive.run({ command: "move", args: ["Destination"], pace: 1 });
      expect(r1.failed).toBeFalsy();

      const pts = frameLog.map((f) => f.cursor).filter((c): c is { x: number; y: number } => c !== undefined);
      expect(pts.length).toBeGreaterThanOrEqual(6);

      // Must land inside Destination's real bounding box
      const destBox = targetBox(surface, "Destination");
      expect(pointInBox(pts.at(-1)!, destBox, 2)).toBe(true);

      // Bell-shaped minimum-jerk velocity profile, zero single-frame teleport, efficient arc (not straight or wandering)
      const straightDist = Math.hypot(pts.at(-1)!.x - pts[0]!.x, pts.at(-1)!.y - pts[0]!.y);
      expect(straightDist).toBeGreaterThan(200);
      const steps: number[] = [];
      let pathLen = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
        steps.push(d);
        pathLen += d;
      }
      const peakStep = Math.max(...steps);
      const peakIdx = steps.indexOf(peakStep);
      expect(peakStep).toBeLessThan(straightDist * 0.35);
      expect(peakIdx).toBeGreaterThan(0);
      expect(peakIdx).toBeLessThan(steps.length - 1);
      expect(steps[0]!).toBeLessThan(peakStep * 0.55);
      expect(steps.at(-1)!).toBeLessThan(peakStep * 0.55);
      expect(pathLen / straightDist).toBeGreaterThan(1.01);
      expect(pathLen / straightDist).toBeLessThan(1.45);

      // Once settled, cursor must auto-sleep with 0 idle redraws
      expect(surface.animating).toBe(false);
      const countAfterSettle = frameLog.length;
      await Bun.sleep(60);
      expect(frameLog.length).toBe(countAfterSettle);
    } finally {
      surface.close();
    }
  });

  test("drive move obeys Fitts's Law independently for target width (at equal distance) and travel distance (at equal width)", async () => {
    // Symmetric arena so width comparison has IDENTICAL distance D, and distance comparison has IDENTICAL width W!
    const FittsArena = feature("fitts", {
      state: {},
      actions: { noop: { run: () => {} } },
      view: (_s, a) => (
        <Stack gap="xl">
          {/* Row 1: equidistant wide target on left vs tiny target on right, with Origin centered directly below */}
          <Stack direction="row" spread>
            <Press label="Save Changes to Workspace Now" onPress={() => a.noop()} />
            <Press label="×" compact onPress={() => a.noop()} />
          </Stack>
          <Stack direction="row" align="center">
            <Press label="Left" onPress={() => a.noop()} />
            <Press label="Near" onPress={() => a.noop()} />
            <Press label="CenterOrigin" onPress={() => a.noop()} />
            <Press label="Far" onPress={() => a.noop()} />
          </Stack>
        </Stack>
      ),
    });

    const engine = new Engine(app({ title: "Fitts", features: [FittsArena], view: () => <FittsArena /> }));
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: 720,
      height: 360,
      animate: true,
      render: () => engine.render(() => {}),
      draw() {},
      copy() {},
    });
    const drive = new Drive(engine, surface, () => {});
    surface.draw();
    try {
      const wideBox = targetBox(surface, "Save Changes to Workspace Now");
      const tinyBox = targetBox(surface, "×");
      expect(wideBox.width).toBeGreaterThan(tinyBox.width * 3);

      // Start from the exact horizontal midpoint between the centers of Wide and Tiny so D is identical!
      const midX = Math.round(((wideBox.x + wideBox.width / 2) + (tinyBox.x + tinyBox.width / 2)) / 2);
      const startY = Math.round(wideBox.y + 180);

      const parkWide = await drive.run({ command: "move", args: [`${midX},${startY}`], pace: 0 });
      expect(parkWide.failed).toBeFalsy();
      const t0 = performance.now();
      const rWide = await drive.run({ command: "move", args: ["Save Changes to Workspace Now"], pace: 1 });
      const wideMs = performance.now() - t0;
      expect(rWide.failed).toBeFalsy();

      await drive.run({ command: "move", args: [`${midX},${startY}`], pace: 0 });
      const t1 = performance.now();
      const rTiny = await drive.run({ command: "move", args: ["×"], pace: 1 });
      const tinyMs = performance.now() - t1;
      expect(rTiny.failed).toBeFalsy();

      // Equal distance D, much smaller width W -> strictly longer Fitts's-Law duration
      expect(tinyMs).toBeGreaterThan(wideMs + 15);

      // Equal width W, longer distance D (20,260 -> 660,260 vs 20,260 -> 140,260) -> strictly longer duration
      await drive.run({ command: "move", args: ["20,260"], pace: 0 });
      const t2 = performance.now();
      await drive.run({ command: "move", args: ["140,260"], pace: 1 });
      const shortMs = performance.now() - t2;

      await drive.run({ command: "move", args: ["20,260"], pace: 0 });
      const t3 = performance.now();
      await drive.run({ command: "move", args: ["660,260"], pace: 1 });
      const longMs = performance.now() - t3;

      expect(longMs).toBeGreaterThan(shortMs + 25);
    } finally {
      surface.close();
    }
  });

  test("drive move curves legibly away from competing controls and never enters Distractor's bounding box on any frame", async () => {
    const { surface, drive, frameLog, hoveredLabels } = openPointerArena();
    try {
      const r0 = await drive.run({ command: "move", args: ["Start"], pace: 1 });
      expect(r0.failed).toBeFalsy();

      const distractorBox = targetBox(surface, "Distractor");
      const destBox = targetBox(surface, "Destination");

      frameLog.length = 0;
      hoveredLabels.length = 0;
      const r1 = await drive.run({ command: "move", args: ["Destination"], pace: 1 });
      expect(r1.failed).toBeFalsy();

      const pts = frameLog.map((f) => f.cursor).filter((c): c is { x: number; y: number } => c !== undefined);
      expect(pts.length).toBeGreaterThanOrEqual(6);

      // Geometry check on EVERY rendered frame (immune to pointer-event throttling!)
      const a = pts[0]!;
      const b = pts.at(-1)!;
      const lineLen = Math.hypot(b.x - a.x, b.y - a.y);
      const maxPerpDeviation = Math.max(
        ...pts.map((p) => Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / Math.max(1, lineLen)),
      );
      expect(maxPerpDeviation).toBeGreaterThan(12);
      for (const p of pts) {
        expect(pointInBox(p, distractorBox)).toBe(false);
      }
      expect(pointInBox(pts.at(-1)!, destBox, 2)).toBe(true);
      expect(hoveredLabels).not.toContain("Distractor");
    } finally {
      surface.close();
    }
  });

  test("drive hover activates hover without pressing, supports --in disambiguation, raw coordinates, errors, and pace: 0 instant mode", async () => {
    const { engine, surface, drive, frameLog } = openPointerArena();
    try {
      // `hover` moves onto Destination and activates hover WITHOUT triggering onPress
      const hoverRes = await drive.run({ command: "hover", args: ["Destination"], pace: 0 });
      expect(hoverRes.failed).toBeFalsy();
      expect(engine.state.arena.pressed).toEqual([]);
      const tipAfterHover = findAgentCursorTip(surface.shapes());
      expect(tipAfterHover).toBeDefined();
      expect(pointInBox(tipAfterHover!, targetBox(surface, "Destination"), 2)).toBe(true);

      // Disambiguated `--in "Row 2"` lands on Row 2's Add button, not Row 1's
      const t0 = performance.now();
      const row2Res = await drive.run({ command: "move", args: ["Add"], within: "Row 2", pace: 0 });
      expect(row2Res.failed).toBeFalsy();
      expect(performance.now() - t0).toBeLessThan(25); // pace: 0 must stay instant for tests!
      const tipRow2 = findAgentCursorTip(surface.shapes())!;
      const addTargets = surface.targets().filter((t) => t.element.props?.label === "Add");
      expect(addTargets).toHaveLength(2);
      expect(pointInBox(tipRow2, addTargets[1]!, 2)).toBe(true);

      // Raw x,y coordinate move works cleanly
      frameLog.length = 0;
      const coordRes = await drive.run({ command: "move", args: ["280,220"], pace: 0 });
      expect(coordRes.failed).toBeFalsy();
      const tipCoord = findAgentCursorTip(surface.shapes())!;
      expect(Math.hypot(tipCoord.x - 280, tipCoord.y - 220)).toBeLessThan(3);

      // Nonexistent target fails cleanly with a helpful error
      const missingRes = await drive.run({ command: "move", args: ["DoesNotExist"], pace: 0 });
      expect(missingRes.failed).toBe(true);
      expect(missingRes.text).toMatch(/DoesNotExist|No /i);
    } finally {
      surface.close();
    }
  });

  test("drive tracks animated moving targets mid-flight, executes bell-paced continuous drags, respects revision fences, and parses CLI commands", async () => {
    const { engine, surface, drive, frameLog } = openPointerArena();
    try {
      // CLI `parseLine` must accept move / hover / drag flags cleanly
      expect(parseLine(`move "Add" --in "Row 2" --pace 1`).words).toEqual(["move", "Add"]);
      expect(parseLine(`hover "Destination"`).words).toEqual(["hover", "Destination"]);
      expect(parseLine(`drag "Sketch" "20,20" "180,90" --pace 1`).words).toEqual(["drag", "Sketch", "20,20", "180,90"]);

      const rStart = await drive.run({ command: "move", args: ["Start"], pace: 0 });
      expect(rStart.failed).toBeFalsy();

      const labelY = () => {
        surface.draw();
        return surface.shapes().find((s): s is TextLine => "text" in s && s.text === "Moving Target")!.y;
      };
      const initialTargetY = labelY();

      // Start pressing "Moving Target", then shift it downward mid-flight while the cursor is approaching!
      frameLog.length = 0;
      const pressPromise = drive.run({ command: "press", args: ["Moving Target"], pace: 1 });
      await Bun.sleep(35);
      engine.apply({ type: "action", name: "arena.shiftTarget", input: {}, by: "person", at: 35, seed: 2 });
      surface.changed();
      const pressReply = await pressPromise;
      expect(pressReply.failed).toBeFalsy();
      expect(engine.state.arena.pressed).toContain("Moving Target");

      // Agent Cursor must have visibly tracked the shifting target down to its NEW Y coordinate
      const cursorPts = frameLog.map((f) => f.cursor).filter((c): c is { x: number; y: number } => c !== undefined);
      expect(cursorPts.length).toBeGreaterThanOrEqual(4);
      const shiftedTargetY = labelY();
      expect(shiftedTargetY).toBeGreaterThan(initialTargetY + 60);
      expect(Math.abs(cursorPts.at(-1)!.y - shiftedTargetY)).toBeLessThan(32);

      // Continuous bell-paced drag on Canvas: onStart at (20,20), smooth intermediate onMove points, arrival at (180,90)
      const dragReply = await drive.run({ command: "drag", args: ["Sketch", "20,20", "180,90"], pace: 1 });
      expect(dragReply.failed).toBeFalsy();
      const stroke: number[] = engine.state.arena.stroke;
      expect(stroke.length).toBeGreaterThanOrEqual(12); // >= 6 (x,y) points
      expect(Math.hypot(stroke[0]! - 20, stroke[1]! - 20)).toBeLessThan(4);
      expect(Math.hypot(stroke.at(-2)! - 180, stroke.at(-1)! - 90)).toBeLessThan(4);

      // Verify non-uniform bell-shaped spacing (launch & landing steps smaller than peak mid-drag step)
      const dragSteps: number[] = [];
      for (let i = 2; i < stroke.length; i += 2) {
        dragSteps.push(Math.hypot(stroke[i]! - stroke[i - 2]!, stroke[i + 1]! - stroke[i - 1]!));
      }
      const maxDragStep = Math.max(...dragSteps);
      expect(dragSteps[0]!).toBeLessThan(maxDragStep * 0.75);
      expect(dragSteps.at(-1)!).toBeLessThan(maxDragStep * 0.75);

      // Stale revision fence on mutating `drag` must reject cleanly
      const staleDrag = await drive.run({ command: "drag", args: ["Sketch", "10,10", "50,50"], revision: 0, pace: 0 });
      expect(staleDrag.failed).toBe(true);
      expect(staleDrag.stale).toBe(true);
    } finally {
      surface.close();
    }
  });
});

// ============================================================================
// Suite 4: Motion Taste Calibration Gallery & Calibrated Design Tokens
// ============================================================================
describe("4. Motion Taste Gallery & calibrated motion personality tokens", () => {
  const GALLERY_APP_SOURCE = `/** @jsxImportSource doomed */
import { app, feature, flag, Press, Stack, Surface, Text } from "doomed";
const Demo = feature("demo", {
  state: { open: flag(false) },
  actions: { toggle: { run: (s) => { s.open = !s.open; } } },
  view: (s, a) => (
    <Stack gap="sm">
      <Press label="Toggle" onPress={() => a.toggle()} />
      {s.open && <Surface key="drawer" motion="spatial"><Text>Drawer content</Text></Surface>}
      <Surface key="footer" motion="spatial"><Text>Footer</Text></Surface>
    </Stack>
  ),
});
export default app({ title: "Gallery", features: [Demo], view: () => <Demo /> });
`;

  test.if(process.platform === "darwin")(
    "MCP exposes doomed_motion_gallery rendering side-by-side preset personalities with ordered metrics, theme support, and path safety",
    async () => {
      await withTempProject(GALLERY_APP_SOURCE, { width: 420, height: 280 }, async (project, projDir, parentDir) => {
        const listed = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { mode: "full" })) as any;
        const toolNames: string[] = listed.result.tools.map((t: any) => t.name);
        expect(toolNames).toContain("doomed_motion_gallery");

        await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });
        await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "doomed_press", arguments: { label: "Toggle" } },
        });

        const safeOut = join(projDir, "dist", "gallery.png");
        mkdirSync(join(projDir, "dist"), { recursive: true });
        const res = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "doomed_motion_gallery", arguments: { format: "png", theme: "dark", json: true, file: safeOut } },
        })) as any;
        expect(res.result.isError).toBeUndefined();

        const img = res.result.content.find((c: any) => c.type === "image");
        const txt = res.result.content.find((c: any) => c.type === "text");
        expect(img).toBeDefined();
        expect(pngDimensions(Buffer.from(img.data, "base64")).width).toBeGreaterThan(420);
        expect(existsSync(safeOut)).toBe(true);

        const gallery = JSON.parse(txt.text);
        const variantNames = gallery.variants.map((v: any) => v.name);
        expect(variantNames).toEqual(expect.arrayContaining(["crisp", "balanced", "expressive", "reduced"]));

        const crisp = gallery.variants.find((v: any) => v.name === "crisp");
        const balanced = gallery.variants.find((v: any) => v.name === "balanced");
        const expressive = gallery.variants.find((v: any) => v.name === "expressive");
        const reduced = gallery.variants.find((v: any) => v.name === "reduced");

        expect(crisp.settleMs).toBeLessThan(expressive.settleMs);
        expect(balanced.settleMs).toBeGreaterThan(0);
        expect(expressive.overshootRatio).toBeGreaterThan(crisp.overshootRatio);
        expect(reduced.spatialDisplacementPx).toBe(0);

        // Path traversal blocked
        const escaped = join(parentDir, "escaped-gallery.png");
        const badRes = (await handleMcpRequest(project, {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: { name: "doomed_motion_gallery", arguments: { file: "../escaped-gallery.png" } },
        })) as any;
        expect(badRes.result.isError).toBe(true);
        expect(existsSync(escaped)).toBe(false);
      });
    },
  );

  test("applying a calibrated motion personality via design.motion.preset changes real Animator settle time, overshoot, and reduced behavior", () => {
    const Demo = feature("preset", {
      state: { moved: flag(false) },
      actions: { move: { run: (s) => { s.moved = !s.moved; } } },
      view: (s) => (
        <Stack gap="sm">
          {s.moved && (
            <Box key="spacer" color="surfaceLow" padding="md">
              <Stack gap="lg">
                <Text>Spacer 1</Text>
                <Text>Spacer 2</Text>
              </Stack>
            </Box>
          )}
          <Box key="follower" motion="spatial">
            <Text>Follower</Text>
          </Box>
        </Stack>
      ),
    });

    const measurePreset = (preset: "crisp" | "balanced" | "expressive" | "reduced") => {
      let clock = 0;
      let shapes: Shape[] = [];
      const engine = new Engine(app({ title: "Preset", features: [Demo], view: () => <Demo /> }));
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: 400,
        height: 320,
        animate: true,
        design: { motion: { preset } } as any,
        now: () => clock,
        render: () => engine.render(() => {}),
        draw: (drawn) => void (shapes = drawn),
        copy() {},
      });
      try {
        const yOf = () => shapes.find((s): s is TextLine => "text" in s && s.text === "Follower")!.y;
        surface.draw();
        const startY = yOf();
        engine.apply({ type: "action", name: "preset.move", input: {}, by: "person", at: 0, seed: 1 });
        surface.draw();
        let maxY = yOf();
        let steps = 0;
        let maxSpatialStep = 0;
        let prevY = maxY;
        while (surface.animating && steps < 180) {
          clock += 8;
          surface.stepAnimations(clock);
          const curY = yOf();
          maxSpatialStep = Math.max(maxSpatialStep, Math.abs(curY - prevY));
          maxY = Math.max(maxY, curY);
          prevY = curY;
          steps++;
        }
        const endY = yOf();
        const travel = Math.abs(endY - startY);
        const overshoot = travel > 0 ? Math.max(0, maxY - endY) / travel : 0;
        return { settleMs: steps * 8, overshoot, maxSpatialStep, travel };
      } finally {
        surface.close();
      }
    };

    const crisp = measurePreset("crisp");
    const expressive = measurePreset("expressive");
    const reduced = measurePreset("reduced");

    expect(crisp.travel).toBeGreaterThan(40);
    // Crisp settles faster and with strictly less overshoot than Expressive
    expect(crisp.settleMs).toBeLessThan(expressive.settleMs);
    expect(expressive.overshoot).toBeGreaterThan(crisp.overshoot + 0.03);
    // Reduced personality eliminates spatial translation steps completely
    expect(reduced.maxSpatialStep).toBe(0);
  });
});
