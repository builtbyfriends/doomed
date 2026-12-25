// Zero-dependency Model Context Protocol (MCP) server over stdio for Doomed apps.
// Exposes warm-cached headless inspection, semantic Markdown UI maps, frame/a11y/motion auditing,
// sync/chaos/explore fuzzing, JPEG/PNG tick screenshots, animated GIF capture, test export, and live window driving.
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { Project } from "./project";
import { agentCommands, type AgentOptions } from "./agent";
import { driveOnce, renderPictureBytes } from "./agent/drive";
import { getGuideTopic, GUIDE_TOPICS } from "./agent/guide";
import { loadApp, sourceFingerprint, type LoadedApp } from "./agent/load";
import { formatOf, renderMotionGallery, renderMotionXRay, renderScreenshotBytes } from "./agent/screenshot";
import { Session } from "./agent/session";
import { formatMotionReport } from "@doomed/ui/motion/inspect";

export type McpToolMode = "compact" | "full";

export interface McpOptions {
  mode?: McpToolMode;
}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, any>;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

const COMPACT_TOOLS: ToolDef[] = [
  {
    name: "doomed_guide",
    description: "Read Doomed guides (list|sync|ui|interactions|testing|evolution|delivery|drive|cli|mcp|all).",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string" }, json: { type: "boolean" } },
    },
  },
  {
    name: "doomed_inspect",
    description: "Headless inspect/media (op: map|screen|state|query|outline|audit|log|sync|shot|clip|motion|motion_gallery; opts: path,text,role,id,at,from,to,fps,last,theme,format,file,deps,dead,motion,strict,includeImage,json).",
    inputSchema: {
      type: "object",
      required: ["op"],
      additionalProperties: true,
      properties: {
        op: { type: "string", enum: ["map", "screen", "state", "query", "outline", "audit", "log", "sync", "shot", "clip", "motion", "motion_gallery"] },
      },
    },
  },
  {
    name: "doomed_act",
    description: "Drive headless session (op: press|type|submit|choose|draw|do|interact|navigate|set|wait|offline|online|push|pull|reject|data|open|rewind|reset|assert|save_test; opts: label,text,value,path,action,id,transition,replace,input,feature,values,duration,mutator,code,message,step,file,name,in,nth).",
    inputSchema: {
      type: "object",
      required: ["op"],
      additionalProperties: true,
      properties: {
        op: {
          type: "string",
          enum: ["press", "type", "submit", "choose", "draw", "do", "interact", "navigate", "set", "wait", "offline", "online", "push", "pull", "reject", "data", "open", "rewind", "reset", "assert", "save_test"],
        },
      },
    },
  },
  {
    name: "doomed_verify",
    description: "Run checks/fuzzers (op: check|explore|chaos; opts: runs,clients,steps,seed,replay,strict,json).",
    inputSchema: {
      type: "object",
      required: ["op"],
      additionalProperties: true,
      properties: { op: { type: "string", enum: ["check", "explore", "chaos"] } },
    },
  },
  {
    name: "doomed_drive",
    description: "Drive live window (command: screen|map|rev|diff|audit|perf|press|type|goto|flash|style|wait|shot; opts: args,in,nth,pace,revision,sinceRevision,timeout,text,noText,idle,synced,format,file,json).",
    inputSchema: {
      type: "object",
      required: ["command"],
      additionalProperties: true,
      properties: { command: { type: "string" }, args: { type: "array", items: { type: "string" } } },
    },
  },
];

const FULL_TOOLS: ToolDef[] = [
  {
    name: "doomed_outline",
    description: "List features, state fields, actions, timers, checks, and optional dependency graph (--deps) and dead-code findings (--dead).",
    inputSchema: {
      type: "object",
      properties: {
        deps: { type: "boolean", description: "Include feature dependency and collection read/write graph" },
        dead: { type: "boolean", description: "Include unused actions, state fields, mutators, collections, and unchecked features" },
        json: { type: "boolean", description: "Emit structured JSON" },
      },
    },
  },
  {
    name: "doomed_map",
    description: "Get the live semantic Markdown UI map: rendered controls with states (empty/disabled/selected/options), feature state, and available actions.",
    inputSchema: { type: "object", properties: { at: { type: "number", description: "Optional tick/step index to inspect" } } },
  },
  {
    name: "doomed_screen",
    description: "Get the compact text representation of the rendered screen.",
    inputSchema: { type: "object", properties: { at: { type: "number" } } },
  },
  {
    name: "doomed_state",
    description: "Inspect app state and synced collections, optionally filtered by a dot path (e.g. 'shop.cart' or 'db.issues').",
    inputSchema: { type: "object", properties: { path: { type: "string" }, at: { type: "number" } } },
  },
  {
    name: "doomed_query",
    description: "Search visible controls, defineInteraction widgets, and options by text, role, or id.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" }, role: { type: "string" }, id: { type: "string" }, at: { type: "number" }, json: { type: "boolean" } },
    },
  },
  {
    name: "doomed_interact",
    description: "Trigger a named transition on a defineInteraction widget instance (e.g. id='select:plan', transition='toggle').",
    inputSchema: {
      type: "object",
      required: ["id", "transition"],
      properties: { id: { type: "string" }, transition: { type: "string" }, input: { type: "object" } },
    },
  },
  {
    name: "doomed_navigate",
    description: "Navigate a createRouter() screen route (e.g. path='/issues/42?tab=logs').",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string" }, replace: { type: "boolean" } },
    },
  },
  {
    name: "doomed_audit",
    description: "Audit the rendered frame for target overlaps, overflow, tiny targets, missing/ambiguous labels, low contrast, hover/focus layout shift, and optional motion stability.",
    inputSchema: {
      type: "object",
      properties: {
        at: { type: "number", description: "Optional tick/step index" },
        theme: { type: "string", enum: ["light", "dark"] },
        motion: { type: "boolean", description: "Also audit animation stability across the transition into this step" },
        design: { type: "boolean", description: "Also run experimental mechanical design, APCA/CVD color, typography, and Gestalt checks" },
        strict: { type: "boolean", description: "Treat warnings as errors" },
        json: { type: "boolean", description: "Emit structured JSON findings" },
      },
    },
  },
  {
    name: "doomed_log",
    description: "Inspect the replayable event history and state diffs.",
    inputSchema: { type: "object", properties: { last: { type: "number" } } },
  },
  {
    name: "doomed_press",
    description: "Press a button by its semantic label.",
    inputSchema: {
      type: "object",
      required: ["label"],
      properties: { label: { type: "string" }, in: { type: "string" }, nth: { type: "number" } },
    },
  },
  {
    name: "doomed_type",
    description: "Set the text of an Input control by its semantic label.",
    inputSchema: {
      type: "object",
      required: ["label", "text"],
      properties: { label: { type: "string" }, text: { type: "string" }, in: { type: "string" }, nth: { type: "number" } },
    },
  },
  {
    name: "doomed_submit",
    description: "Submit (press Enter in) an Input control by its semantic label.",
    inputSchema: {
      type: "object",
      required: ["label"],
      properties: { label: { type: "string" }, in: { type: "string" }, nth: { type: "number" } },
    },
  },
  {
    name: "doomed_choose",
    description: "Select an option on a Choice control by label and option value.",
    inputSchema: {
      type: "object",
      required: ["label", "value"],
      properties: { label: { type: "string" }, value: { type: "string" }, in: { type: "string" }, nth: { type: "number" } },
    },
  },
  {
    name: "doomed_draw",
    description: "Draw an SVG path (e.g. 'M10 10 L90 40') on a Canvas control.",
    inputSchema: {
      type: "object",
      required: ["label", "path"],
      properties: { label: { type: "string" }, path: { type: "string" }, in: { type: "string" }, nth: { type: "number" } },
    },
  },
  {
    name: "doomed_do",
    description: "Dispatch a feature action directly by name (e.g. 'shop.add') with optional JSON input.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: { action: { type: "string" }, input: { type: "object" } },
    },
  },
  {
    name: "doomed_set",
    description: "Inject arbitrary state values into a feature (e.g. toggling feature flags or edge states) for visual or behavioral inspection.",
    inputSchema: {
      type: "object",
      required: ["feature", "values"],
      properties: { feature: { type: "string" }, values: { type: "object" } },
    },
  },
  {
    name: "doomed_wait",
    description: "Advance simulated time (e.g. '5s', '500ms') and fire scheduled timers.",
    inputSchema: { type: "object", required: ["duration"], properties: { duration: { type: "string" } } },
  },
  {
    name: "doomed_sync",
    description: "Inspect sync status, cookie, pending outbox mutations, rejections, and live peers.",
    inputSchema: { type: "object", properties: { at: { type: "number" } } },
  },
  {
    name: "doomed_offline",
    description: "Simulate dropping network connectivity in the headless session.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doomed_online",
    description: "Restore network connectivity and flush pending mutations in the headless session.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doomed_push",
    description: "Manually push pending outbox mutations to the simulated sync server.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doomed_pull",
    description: "Manually pull confirmed deltas from the simulated sync server.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doomed_reject",
    description: "Inject a permanent server rejection on the next push of a mutator.",
    inputSchema: {
      type: "object",
      required: ["mutator"],
      properties: { mutator: { type: "string" }, code: { type: "string" }, message: { type: "string" } },
    },
  },
  {
    name: "doomed_data",
    description: "Inspect or modify simulated sync server collections (e.g. path 'products.Mug.stock').",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, value: { description: "Optional JSON value to write" } },
    },
  },
  {
    name: "doomed_open",
    description: "Load the recording of the app's last live run into the headless session for time-travel debugging.",
    inputSchema: { type: "object", properties: { file: { type: "string" } } },
  },
  {
    name: "doomed_rewind",
    description: "Rewind the deterministic session to step N (0 is initial state).",
    inputSchema: { type: "object", required: ["step"], properties: { step: { type: "number" } } },
  },
  {
    name: "doomed_reset",
    description: "Reset the headless session back to a fresh app launch.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "doomed_assert",
    description: "Assert that text is currently visible on screen (or within a group) and record the assertion for doomed_save_test.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: { text: { type: "string" }, in: { type: "string" } },
    },
  },
  {
    name: "doomed_save_test",
    description: "Export the session's recorded semantic interactions and assertions as a deterministic .test.ts file inside the project directory.",
    inputSchema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string" }, name: { type: "string" } },
    },
  },
  {
    name: "doomed_shot",
    description: "Render a headless JPEG or PNG snapshot of the app at any tick without launching a window, returning the image inline (and optionally writing to a project-scoped file).",
    inputSchema: {
      type: "object",
      properties: {
        at: { type: "number", description: "Tick/step index (defaults to latest)" },
        theme: { type: "string", enum: ["light", "dark"] },
        format: { type: "string", enum: ["jpeg", "png"], description: "Defaults to jpeg" },
        file: { type: "string", description: "Optional output file path inside project directory" },
      },
    },
  },
  {
    name: "doomed_clip",
    description: "Render a headless animated GIF across a range of ticks (from..to) into a file inside the project directory.",
    inputSchema: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "string" },
        from: { type: "number" },
        to: { type: "number" },
        fps: { type: "number" },
        theme: { type: "string", enum: ["light", "dark"] },
      },
    },
  },
  {
    name: "doomed_motion",
    description:
      "Render a Motion X-Ray of the transition into tick N: returns a composite chronophotograph + extrema filmstrip PNG and structured kinematic choreography metrics (entropy, clusters, crossings, overshoot, smoothness, reduced-motion).",
    inputSchema: {
      type: "object",
      properties: {
        at: { type: "number", description: "Target tick/step index (defaults to latest)" },
        theme: { type: "string", enum: ["light", "dark"] },
        format: { type: "string", enum: ["png", "jpeg"], description: "Defaults to png" },
        file: { type: "string", description: "Optional project-scoped output path for the X-Ray image" },
        includeImage: { type: "boolean", description: "Include inline image bytes (default true)" },
        json: { type: "boolean", description: "Emit structured JSON report instead of Markdown narrative" },
      },
    },
  },
  {
    name: "doomed_motion_gallery",
    description:
      "Render a side-by-side Motion Taste Gallery comparing crisp, balanced, expressive, and reduced motion personalities with comparative settle/overshoot/displacement metrics.",
    inputSchema: {
      type: "object",
      properties: {
        at: { type: "number", description: "Target tick/step index (defaults to latest)" },
        theme: { type: "string", enum: ["light", "dark"] },
        format: { type: "string", enum: ["png", "jpeg"], description: "Defaults to png" },
        file: { type: "string", description: "Optional project-scoped output path for the gallery image" },
        includeImage: { type: "boolean", description: "Include inline image bytes (default true)" },
        json: { type: "boolean", description: "Emit structured JSON variants report" },
      },
    },
  },
  {
    name: "doomed_explore",
    description: "Fuzz the app (including offline/online, rejections, relaunches, canvas, and timers) or replay a dm1_ token.",
    inputSchema: {
      type: "object",
      properties: {
        runs: { type: "number" },
        replay: { type: "string", description: "Copy-pasteable dm1_ replay token" },
        json: { type: "boolean" },
      },
    },
  },
  {
    name: "doomed_chaos",
    description: "Run deterministic multi-client sync chaos fuzzing across offline partitions, dropped ACKs, and crash relaunches.",
    inputSchema: {
      type: "object",
      properties: {
        runs: { type: "number" },
        clients: { type: "number" },
        steps: { type: "number" },
        seed: { type: "number" },
        json: { type: "boolean" },
      },
    },
  },
  {
    name: "doomed_check",
    description: "Run TypeScript type checking, Doomed AST rules, frame audit, unit tests, and randomized exploration.",
    inputSchema: {
      type: "object",
      properties: {
        runs: { type: "number" },
        strict: { type: "boolean" },
        design: { type: "boolean", description: "Include experimental mechanical design checks with admissible-alternative fixes" },
        json: { type: "boolean" },
      },
    },
  },
  {
    name: "doomed_drive",
    description:
      "Send a live command to a running `doomed start` window (screen, map, rev, diff, audit, perf, move, hover, drag, press, type, goto, flash, style, wait, shot). `shot` returns inline image bytes.",
    inputSchema: {
      type: "object",
      required: ["command"],
      properties: {
        command: { type: "string" },
        args: { type: "array", items: { type: "string" } },
        in: { type: "string" },
        nth: { type: "number" },
        pace: { type: "number" },
        revision: { type: "number", description: "Expected UI revision fence for mutating commands" },
        sinceRevision: { type: "number", description: "Baseline revision for `diff`" },
        timeout: { type: "number", description: "Timeout in ms for condition-based `wait`" },
        text: { type: "string", description: "Condition-based `wait` substring" },
        noText: { type: "string", description: "Condition-based `wait` absent substring" },
        idle: { type: "boolean", description: "Condition-based `wait` until animations settle" },
        synced: { type: "boolean", description: "Condition-based `wait` until outbox drains" },
        format: { type: "string", enum: ["jpeg", "png"], description: "Inline image format for `shot` (default jpeg)" },
        file: { type: "string", description: "Optional project-scoped file path to also save `shot`" },
        json: { type: "boolean" },
      },
    },
  },
];

interface WarmEntry {
  fingerprint: string;
  loaded: LoadedApp;
}

const warmCache = new Map<string, WarmEntry>();

function nearestExistingRealpath(target: string): { existing: string; tail: string } {
  let cursor = target;
  const parts: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) break;
    parts.unshift(relative(parent, cursor));
    cursor = parent;
  }
  const existing = existsSync(cursor) ? realpathSync(cursor) : cursor;
  return { existing, tail: parts.join("/") };
}

/** Rejects any write path that escapes `project.directory` via `..`, symlinks, or absolute outside paths. */
export function resolveInsideProject(project: Project, rawPath: string): string {
  if (!rawPath || typeof rawPath !== "string") throw new Error("Output file path is required");
  const root = existsSync(project.directory) ? realpathSync(project.directory) : resolve(project.directory);
  const candidate = resolve(root, rawPath);
  const { existing, tail } = nearestExistingRealpath(candidate);
  const resolved = tail ? resolve(existing, tail) : existing;
  const rel = relative(root, resolved);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Refusing to write outside project directory: ${rawPath}`);
  }
  return resolved;
}

async function getLoadedApp(project: Project): Promise<LoadedApp> {
  const entryDir = dirname(resolve(project.directory, project.config.entry));
  const fingerprint = sourceFingerprint(entryDir);
  const cached = warmCache.get(project.directory);
  if (cached && cached.fingerprint === fingerprint) return cached.loaded;
  const loaded = await loadApp(project, { fresh: Boolean(cached) });
  warmCache.set(project.directory, { fingerprint, loaded });
  return loaded;
}

/** Runs `body` while capturing `console.log` into a string so stdio stays clean JSON-RPC. */
async function captureLog<T>(body: () => Promise<T>): Promise<{ value: T; output: string }> {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...parts: unknown[]) => {
    lines.push(parts.map((p) => (typeof p === "string" ? p : String(p))).join(" "));
  };
  try {
    const value = await body();
    return { value, output: lines.join("\n") };
  } finally {
    console.log = orig;
  }
}

/** Handles one MCP JSON-RPC request and returns a response payload (or undefined for notifications). */
export async function handleMcpRequest(
  project: Project,
  req: JsonRpcRequest,
  options: McpOptions = {},
): Promise<Record<string, unknown> | undefined> {
  if (req.method === "notifications/initialized" || req.method.startsWith("notifications/")) return undefined;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: req.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: req.id ?? null, error: { code, message } });

  try {
    switch (req.method) {
      case "initialize":
        return ok({
          protocolVersion: req.params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "doomed", version: "1.0.0" },
        });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: options.mode === "full" ? FULL_TOOLS : COMPACT_TOOLS });
      case "tools/call": {
        const toolName: string = req.params?.name ?? "";
        const a: Record<string, any> = req.params?.arguments ?? {};
        const result = await invokeTool(project, toolName, a);
        return ok(result);
      }
      default:
        return err(-32601, `Method not found: ${req.method}`);
    }
  } catch (error) {
    return err(-32000, error instanceof Error ? error.message : String(error));
  }
}

async function invokeTool(
  project: Project,
  name: string,
  a: Record<string, any>,
): Promise<{ content: Record<string, unknown>[]; isError?: boolean }> {
  try {
    // Compact coarse tools delegate cleanly to the unified handlers below (keeping legacy aliases 100% compatible).
    if (name === "doomed_guide") {
      const topic = typeof a.topic === "string" && a.topic.length > 0 ? a.topic : "list";
      if (topic === "list") {
        const topics = GUIDE_TOPICS.map(({ id, title, summary }) => ({ id, title, summary }));
        const text = a.json
          ? JSON.stringify({ ok: true, topics })
          : topics.map((t) => `- **${t.id}**: ${t.title} — ${t.summary}`).join("\n");
        return { content: [{ type: "text", text }] };
      }
      if (topic === "all") {
        const docs = GUIDE_TOPICS.map((t) => getGuideTopic(t.id)).filter(Boolean);
        const text = a.json ? JSON.stringify({ ok: true, topics: docs }) : docs.map((d) => d!.content).join("\n\n---\n\n");
        return { content: [{ type: "text", text }] };
      }
      const doc = getGuideTopic(topic);
      if (!doc) {
        return {
          content: [{ type: "text", text: `Unknown guide topic: ${topic}. Valid: ${GUIDE_TOPICS.map((t) => t.id).join(", ")}` }],
          isError: true,
        };
      }
      return { content: [{ type: "text", text: a.json ? JSON.stringify({ ok: true, ...doc }) : doc.content }] };
    }

    if (name === "doomed_inspect" || name === "doomed_act" || name === "doomed_verify") {
      const op = String(a.op ?? "");
      const rest = { ...a };
      delete rest.op;
      return invokeTool(project, `doomed_${op}`, rest);
    }
    if (name === "doomed_drive") {
      const reply = await driveOnce(project, [a.command, ...(a.args ?? [])], {
        in: a.in,
        nth: a.nth,
        pace: a.pace,
        revision: a.revision,
        since: a.sinceRevision,
        timeout: a.timeout,
        text: a.text,
        noText: a.noText,
        idle: a.idle,
        synced: a.synced,
        json: a.json,
      });
      if (reply.picture) {
        const outPath = a.file ?? a.args?.[0];
        const safeFile = outPath ? resolveInsideProject(project, outPath) : undefined;
        const format = a.format === "png" || a.format === "jpeg" ? a.format : safeFile ? formatOf(safeFile) : "jpeg";
        const bytes = await renderPictureBytes(reply.picture, format);
        if (safeFile) await Bun.write(safeFile, bytes);
        return {
          content: [
            { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: format === "jpeg" ? "image/jpeg" : "image/png" },
            ...(safeFile ? [{ type: "text", text: `Saved ${safeFile} (${bytes.byteLength} bytes)` }] : []),
          ],
        };
      }
      const text = a.json
        ? JSON.stringify(reply.data ?? { ok: !reply.failed, text: reply.text, revision: reply.revision, ...(reply.stale && { stale: true }) })
        : reply.text || (reply.failed ? "failed" : "ok");
      return { content: [{ type: "text", text }], ...(reply.failed && { isError: true }) };
    }

    const loaded = await getLoadedApp(project);
    const session = await Session.open(project, loaded);

    if (name === "doomed_shot") {
      const safeFile = a.file ? resolveInsideProject(project, a.file) : undefined;
      const format = a.format === "png" || a.format === "jpeg" ? a.format : safeFile ? formatOf(safeFile) : "jpeg";
      const bytes = await renderScreenshotBytes(session.replay(a.at), project.config, a.theme === "dark", format);
      if (safeFile) await Bun.write(safeFile, bytes);
      const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
      return {
        content: [
          { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType },
          ...(safeFile ? [{ type: "text", text: `Saved ${a.file} (${bytes.byteLength} bytes)` }] : []),
        ],
      };
    }

    if (name === "doomed_motion") {
      const safeFile = a.file ? resolveInsideProject(project, a.file) : undefined;
      const format = a.format === "png" || a.format === "jpeg" ? a.format : safeFile ? formatOf(safeFile) : "png";
      const includeImage = a.includeImage !== false;
      const { report, image } = await renderMotionXRay(session, project.config, {
        at: a.at,
        isDark: a.theme === "dark",
        format,
        includeImage,
      });
      if (safeFile && image) await Bun.write(safeFile, image);
      const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
      const text = a.json ? JSON.stringify(report) : formatMotionReport(report);
      return {
        content: [
          ...(image ? [{ type: "image", data: Buffer.from(image).toString("base64"), mimeType }] : []),
          { type: "text", text },
        ],
      };
    }

    if (name === "doomed_motion_gallery") {
      const safeFile = a.file ? resolveInsideProject(project, a.file) : undefined;
      const format = a.format === "png" || a.format === "jpeg" ? a.format : safeFile ? formatOf(safeFile) : "png";
      const includeImage = a.includeImage !== false;
      const { variants, image } = await renderMotionGallery(session, project.config, {
        at: a.at,
        isDark: a.theme === "dark",
        format,
        includeImage,
      });
      if (safeFile && image) await Bun.write(safeFile, image);
      const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
      const text = a.json
        ? JSON.stringify({ variants })
        : variants
            .map((v) => `- **${v.name}**: settle ${v.settleMs}ms, overshoot ${Math.round(v.overshootRatio * 100)}%, spatial ${v.spatialDisplacementPx}px, smoothness ${v.smoothness}`)
            .join("\n");
      return {
        content: [
          ...(image ? [{ type: "image", data: Buffer.from(image).toString("base64"), mimeType }] : []),
          { type: "text", text },
        ],
      };
    }

    const mapCall = (): { cmd: string; args: string[]; options: AgentOptions } => {
      switch (name) {
        case "doomed_outline":
          return { cmd: "outline", args: [], options: { deps: a.deps, dead: a.dead, json: a.json } };
        case "doomed_map":
          return { cmd: "map", args: [], options: { at: a.at } };
        case "doomed_screen":
          return { cmd: "screen", args: [], options: { at: a.at } };
        case "doomed_state":
          return { cmd: "state", args: a.path ? [a.path] : [], options: { at: a.at } };
        case "doomed_query":
          return { cmd: "query", args: a.text ? [a.text] : [], options: { role: a.role, id: a.id, at: a.at, json: a.json } };
        case "doomed_interact":
          return { cmd: "interact", args: [a.id, a.transition, JSON.stringify(a.input ?? {})], options: {} };
        case "doomed_navigate":
          return { cmd: "navigate", args: [a.path], options: { replace: a.replace } };
        case "doomed_audit":
          return { cmd: "audit", args: [], options: { at: a.at, theme: a.theme, motion: a.motion, design: a.design, strict: a.strict, json: a.json } };
        case "doomed_log":
          return { cmd: "log", args: [], options: { last: a.last } };
        case "doomed_press":
          return { cmd: "press", args: [a.label], options: { in: a.in, nth: a.nth } };
        case "doomed_type":
          return { cmd: "type", args: [a.label, a.text], options: { in: a.in, nth: a.nth } };
        case "doomed_submit":
          return { cmd: "submit", args: [a.label], options: { in: a.in, nth: a.nth } };
        case "doomed_choose":
          return { cmd: "choose", args: [a.label, a.value], options: { in: a.in, nth: a.nth } };
        case "doomed_draw":
          return { cmd: "draw", args: [a.label, a.path], options: { in: a.in, nth: a.nth } };
        case "doomed_do":
          return { cmd: "do", args: [a.action, JSON.stringify(a.input ?? {})], options: {} };
        case "doomed_set":
          return { cmd: "set", args: [a.feature, JSON.stringify(a.values)], options: {} };
        case "doomed_wait":
          return { cmd: "wait", args: [a.duration], options: {} };
        case "doomed_sync":
          return { cmd: "sync", args: [], options: { at: a.at } };
        case "doomed_offline":
          return { cmd: "offline", args: [], options: {} };
        case "doomed_online":
          return { cmd: "online", args: [], options: {} };
        case "doomed_push":
          return { cmd: "push", args: [], options: {} };
        case "doomed_pull":
          return { cmd: "pull", args: [], options: {} };
        case "doomed_reject":
          return {
            cmd: "reject",
            args: [a.mutator, ...(a.code !== undefined ? [a.code] : []), ...(a.message !== undefined ? [a.message] : [])],
            options: {},
          };
        case "doomed_data":
          return {
            cmd: "data",
            args: [...(a.path !== undefined ? [a.path] : []), ...(a.value !== undefined ? [JSON.stringify(a.value)] : [])],
            options: {},
          };
        case "doomed_open":
          return { cmd: "open", args: a.file ? [a.file] : [], options: {} };
        case "doomed_rewind":
          return { cmd: "rewind", args: [String(a.step)], options: {} };
        case "doomed_reset":
          return { cmd: "reset", args: [], options: {} };
        case "doomed_assert":
          return { cmd: "assert", args: [a.text], options: { in: a.in } };
        case "doomed_save_test": {
          const safeFile = resolveInsideProject(project, a.file);
          return { cmd: "save-test", args: a.name ? [safeFile, a.name] : [safeFile], options: {} };
        }
        case "doomed_clip": {
          const safeFile = resolveInsideProject(project, a.file);
          return { cmd: "clip", args: [safeFile], options: { from: a.from, to: a.to, fps: a.fps, theme: a.theme } };
        }
        case "doomed_explore":
          return { cmd: "explore", args: [], options: { runs: a.runs, replay: a.replay, json: a.json } };
        case "doomed_chaos":
          return { cmd: "chaos", args: [], options: { runs: a.runs, clients: a.clients, steps: a.steps, seed: a.seed, json: a.json } };
        case "doomed_check":
          return { cmd: "check", args: [], options: { runs: a.runs, strict: a.strict, design: a.design, json: a.json } };
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    };

    const { cmd, args, options } = mapCall();
    const { value, output } = await captureLog(async () => agentCommands[cmd]!({ project, loaded, session, args, options }));
    const failed = value === false;
    return { content: [{ type: "text", text: output || "ok" }], ...(failed && { isError: true }) };
  } catch (error) {
    return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
  }
}

/** Starts the newline-delimited JSON-RPC 2.0 MCP server on stdin/stdout. */
export async function runMcpServer(project: Project, options: McpOptions = {}): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let req: JsonRpcRequest;
    try {
      req = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
      continue;
    }
    const response = await handleMcpRequest(project, req, options);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}
