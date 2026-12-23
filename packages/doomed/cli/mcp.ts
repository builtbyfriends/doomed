// Zero-dependency Model Context Protocol (MCP) server over stdio for Doomed apps.
// Exposes headless inspection, semantic Markdown UI maps, action execution, state injection,
// JPEG/PNG tick screenshots, animated GIF capture, test export, and live window driving.
import { createInterface } from "node:readline";
import type { Project } from "./project";
import { agentCommands, type AgentOptions } from "./agent";
import { drive } from "./agent/drive";
import { loadApp } from "./agent/load";
import { formatOf, renderScreenshotBytes } from "./agent/screenshot";
import { Session } from "./agent/session";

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

const TOOLS: ToolDef[] = [
  {
    name: "doomed_outline",
    description: "List all features, state fields, actions, reads, writes, timers, and checks of the Doomed app.",
    inputSchema: { type: "object", properties: {} },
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
    description: "Inspect app state and fetched read/write data, optionally filtered by a dot path (e.g. 'shop.cart').",
    inputSchema: { type: "object", properties: { path: { type: "string" }, at: { type: "number" } } },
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
    description: "Export the session's recorded semantic interactions and assertions as a deterministic .test.ts file.",
    inputSchema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string" }, name: { type: "string" } },
    },
  },
  {
    name: "doomed_shot",
    description: "Render a headless JPEG or PNG snapshot of the app at any tick without launching a window, returning the image inline (and optionally writing to a file).",
    inputSchema: {
      type: "object",
      properties: {
        at: { type: "number", description: "Tick/step index (defaults to latest)" },
        theme: { type: "string", enum: ["light", "dark"] },
        format: { type: "string", enum: ["jpeg", "png"], description: "Defaults to jpeg" },
        file: { type: "string", description: "Optional output file path" },
      },
    },
  },
  {
    name: "doomed_clip",
    description: "Render a headless animated GIF across a range of ticks (from..to).",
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
    name: "doomed_check",
    description: "Run TypeScript type checking, Doomed rules, unit tests, and randomized exploration.",
    inputSchema: { type: "object", properties: { runs: { type: "number" } } },
  },
  {
    name: "doomed_drive",
    description: "Send a live command to a running `doomed start` window (e.g. screen, map, press, type, goto, flash, style).",
    inputSchema: {
      type: "object",
      required: ["command"],
      properties: {
        command: { type: "string" },
        args: { type: "array", items: { type: "string" } },
        in: { type: "string" },
        nth: { type: "number" },
        pace: { type: "number" },
      },
    },
  },
];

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
export async function handleMcpRequest(project: Project, req: JsonRpcRequest): Promise<Record<string, unknown> | undefined> {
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
        return ok({ tools: TOOLS });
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
    if (name === "doomed_drive") {
      const { value, output } = await captureLog(() =>
        drive(project, [a.command, ...(a.args ?? [])], { in: a.in, nth: a.nth, pace: a.pace }),
      );
      return { content: [{ type: "text", text: output || (value ? "ok" : "failed") }], isError: !value };
    }

    const loaded = await loadApp(project);
    const session = await Session.open(project, loaded);

    if (name === "doomed_shot") {
      const format = a.format === "png" || a.format === "jpeg" ? a.format : a.file ? formatOf(a.file) : "jpeg";
      const bytes = await renderScreenshotBytes(session.replay(a.at), project.config, a.theme === "dark", format);
      if (a.file) await Bun.write(a.file, bytes);
      const mimeType = format === "jpeg" ? "image/jpeg" : "image/png";
      return {
        content: [
          { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType },
          ...(a.file ? [{ type: "text", text: `Saved ${a.file} (${bytes.byteLength} bytes)` }] : []),
        ],
      };
    }

    const mapCall = (): { cmd: string; args: string[]; options: AgentOptions } => {
      switch (name) {
        case "doomed_outline":
          return { cmd: "outline", args: [], options: {} };
        case "doomed_map":
          return { cmd: "map", args: [], options: { at: a.at } };
        case "doomed_screen":
          return { cmd: "screen", args: [], options: { at: a.at } };
        case "doomed_state":
          return { cmd: "state", args: a.path ? [a.path] : [], options: { at: a.at } };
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
        case "doomed_rewind":
          return { cmd: "rewind", args: [String(a.step)], options: {} };
        case "doomed_reset":
          return { cmd: "reset", args: [], options: {} };
        case "doomed_assert":
          return { cmd: "assert", args: [a.text], options: { in: a.in } };
        case "doomed_save_test":
          return { cmd: "save-test", args: a.name ? [a.file, a.name] : [a.file], options: {} };
        case "doomed_clip":
          return { cmd: "clip", args: [a.file], options: { from: a.from, to: a.to, fps: a.fps, theme: a.theme } };
        case "doomed_check":
          return { cmd: "check", args: [], options: { runs: a.runs } };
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
export async function runMcpServer(project: Project): Promise<void> {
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
    const response = await handleMcpRequest(project, req);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}
