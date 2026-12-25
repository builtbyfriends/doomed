// UI-SDK Runtime Agent Bridge (`createAgent`) + WebMCP Tool Registration (`registerWebMcpTools`).
// Gives AI agents a structured, policy-gated `snapshot() / query() / act()` API directly over Doomed's
// deterministic Engine & Element tree — with zero DOM scraping or screenshot round-trips.
import type { InteractionInfo } from "../kit/behaviors";
import type { Engine, Outcome } from "../engine";
import type { Element } from "../feature";
import { describeShape } from "@doomed/protocol/fields";
import { toMarkdown } from "../inspect";
import type { RouterFeature } from "../router";
import { optionsOf, textOf } from "../screen";

export interface AgentControl {
  id?: string;
  type: string;
  role: string;
  label: string;
  value?: string;
  selected?: boolean;
  checked?: boolean | "mixed";
  expanded?: boolean;
  disabled?: boolean;
  valueMin?: number;
  valueMax?: number;
  valueNow?: number;
  options?: { value: string; label: string }[];
}

export interface AgentActionInfo {
  name: string;
  input: string;
}

export interface AgentRouteInfo {
  path: string;
  screen: string | null;
  params: Record<string, string>;
  query: Record<string, string>;
  title?: string;
}

export interface AgentSnapshot {
  title: string;
  route?: AgentRouteInfo;
  controls: AgentControl[];
  interactions: InteractionInfo[];
  actions: AgentActionInfo[];
  /** Redacted semantic Markdown view of visible text, controls, state, sync status, and actions. */
  markdown: string;
}

export interface AgentQuery {
  id?: string;
  role?: string;
  text?: string;
  name?: string;
}

export interface AgentQueryMatch {
  kind: "control" | "interaction" | "option";
  id?: string;
  role?: string;
  label: string;
  value?: string;
  control?: AgentControl;
  interaction?: InteractionInfo;
}

export type AgentStep =
  | { type: "press"; label?: string; id?: string; shift?: boolean; mod?: boolean; alt?: boolean }
  | { type: "type"; label?: string; id?: string; text: string; submit?: boolean }
  | { type: "choose"; label?: string; id?: string; value: string }
  | { type: "interact"; id: string; transition: string; input?: any }
  | { type: "action"; name: string; input?: any }
  | { type: "navigate"; path: string; replace?: boolean }
  | { type: "key"; label?: string; id?: string; key: string; text?: string; shift?: boolean; mod?: boolean; alt?: boolean };

export interface AgentStepResult {
  ok: boolean;
  step: AgentStep;
  blocked?: boolean;
  error?: string;
}

export interface AgentOptions {
  /** Optional safety policy hook evaluated before every `act()` step (matching UI-SDK `allow`). */
  allow?: (step: AgentStep) => boolean;
  /** Optional callback invoked after each `engine.apply()` outcome (e.g. to persist/push sync mutations). */
  onOutcome?: (outcome: Outcome) => void;
  /** Optional callback invoked after state-changing steps (e.g. to refresh a live Web DOM mount). */
  onChange?: () => void;
  /** Optional deterministic clock override for action/widget timestamps. */
  now?: () => number;
  /** Optional deterministic seed override. */
  seed?: () => number;
}

export interface DoomedAgent {
  snapshot(): AgentSnapshot;
  query(filter?: AgentQuery): AgentQueryMatch[];
  act(steps: AgentStep | readonly AgentStep[]): AgentStepResult[];
}

export interface WebMcpToolAnnotations {
  readOnlyHint?: boolean;
}

export interface WebMcpToolRegistration {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
  annotations?: WebMcpToolAnnotations;
  execute: (args: any, context?: { signal?: AbortSignal }) => any | Promise<any>;
}

export interface WebMcpModelContext {
  registerTool(tool: WebMcpToolRegistration, options?: { signal?: AbortSignal }): void | Promise<void>;
  unregisterTool?(name: string): void;
}

const INTERACTIVE_TYPES = new Set(["Press", "Input", "TextArea", "Choice", "Link", "Canvas"]);
const DEFAULT_ROLES: Record<string, string> = {
  Press: "button",
  Input: "textbox",
  TextArea: "textbox",
  Choice: "radiogroup",
  Link: "link",
  Canvas: "img",
};

function collectElements(elements: Element[], out: Element[] = []): Element[] {
  for (const el of elements) {
    out.push(el);
    if (Array.isArray(el.props?.children)) collectElements(el.props.children, out);
  }
  return out;
}

function extractControls(elements: Element[]): AgentControl[] {
  const out: AgentControl[] = [];
  for (const el of collectElements(elements)) {
    const p = el.props ?? {};
    const a = p.a11y;
    if (!INTERACTIVE_TYPES.has(el.type) && !a?.role) continue;
    const ctrl: AgentControl = {
      type: el.type,
      role: String(a?.role ?? DEFAULT_ROLES[el.type] ?? "region"),
      label: String(p.label ?? (el.type === "Press" ? textOf(el) : "") ?? ""),
    };
    if (p.id !== undefined) ctrl.id = String(p.id);
    if (p.disabled) ctrl.disabled = true;
    if (p.selected !== undefined) ctrl.selected = Boolean(p.selected);
    if (a) {
      if (a.checked !== undefined) ctrl.checked = a.checked;
      if (a.expanded !== undefined) ctrl.expanded = Boolean(a.expanded);
      if (a.valueMin !== undefined) ctrl.valueMin = a.valueMin;
      if (a.valueMax !== undefined) ctrl.valueMax = a.valueMax;
      if (a.valueNow !== undefined) ctrl.valueNow = a.valueNow;
    }
    if (el.type === "Input" || el.type === "TextArea") {
      ctrl.value = p.secure ? (p.value ? "[redacted]" : "") : String(p.value ?? "");
    } else if (el.type === "Choice") {
      ctrl.value = String(p.value ?? "");
      ctrl.options = optionsOf(el);
    }
    out.push(ctrl);
  }
  return out;
}

function findTargetElement(elements: Element[], step: { id?: string; label?: string }, allowedTypes?: Set<string>): Element | undefined {
  const all = collectElements(elements);
  if (step.id) {
    const byId = all.find((el) => el.props?.id === step.id && (!allowedTypes || allowedTypes.has(el.type)));
    if (byId) return byId;
  }
  if (step.label) {
    const byExact = all.find(
      (el) => (!allowedTypes || allowedTypes.has(el.type)) && (el.props?.label === step.label || textOf(el) === step.label),
    );
    if (byExact) return byExact;
    const lower = step.label.toLowerCase();
    return all.find(
      (el) => (!allowedTypes || allowedTypes.has(el.type)) && String(el.props?.label ?? "").toLowerCase().includes(lower),
    );
  }
  return undefined;
}

/**
 * Creates a UI-SDK-compatible runtime Agent Bridge (`snapshot`, `query`, `act`) directly over a Doomed `Engine`.
 * Supports a getter `() => Engine` so Web HMR hot-swaps automatically bind to the latest live Engine.
 */
export function createAgent(engineOrGetter: Engine | (() => Engine), options: AgentOptions = {}): DoomedAgent {
  const getEngine = typeof engineOrGetter === "function" ? engineOrGetter : () => engineOrGetter;
  const now = options.now ?? (() => Date.now());
  const seed = options.seed ?? (() => 1);

  const actFn = (name: string, input: any) => {
    const out = getEngine().apply({ type: "action", name, input, by: "agent", at: now(), seed: seed() });
    options.onOutcome?.(out);
  };
  const widgetFn = (id: string, transition: string, input: any) => {
    const out = getEngine().apply({ type: "widget", id, transition, input, at: now(), seed: seed() });
    options.onOutcome?.(out);
  };

  const renderTree = (): Element[] => getEngine().render(actFn, widgetFn);

  const resolveRoute = (engine: Engine): AgentRouteInfo | undefined => {
    const routerFeat = engine.app.features.find((f): f is RouterFeature => Boolean((f as any).router));
    if (!routerFeat) return undefined;
    const path = String(engine.state[routerFeat.router.name]?.path ?? routerFeat.router.initial);
    const resolved = routerFeat.router.resolve(path, engine.state);
    return {
      path: resolved.path,
      screen: resolved.screen?.screen ?? null,
      params: resolved.params,
      query: resolved.query,
      ...(resolved.title && { title: resolved.title }),
    };
  };

  const snapshot = (): AgentSnapshot => {
    const engine = getEngine();
    const elements = renderTree();
    const actions: AgentActionInfo[] = [];
    const featureByName = new Map(engine.app.features.map((f) => [f.feature, f]));
    for (const { feature, definition } of engine.app.features) {
      if (definition.scoped) continue;
      for (const [name, action] of Object.entries<any>(definition.actions ?? {})) {
        actions.push({ name: `${feature}.${name}`, input: describeShape(action.input) });
      }
    }
    for (const inst of engine.scopedInstances()) {
      const feat = featureByName.get(inst.feature);
      for (const [name, action] of Object.entries<any>(feat?.definition.actions ?? {})) {
        actions.push({ name: `${inst.id}.${name}`, input: describeShape(action.input) });
      }
    }
    const route = resolveRoute(engine);
    return {
      title: engine.app.title,
      ...(route && { route }),
      controls: extractControls(elements),
      interactions: engine.interactions(),
      actions,
      markdown: toMarkdown(engine, elements),
    };
  };

  const query = (filter: AgentQuery = {}): AgentQueryMatch[] => {
    const snap = snapshot();
    const matches: AgentQueryMatch[] = [];
    const textNeedle = filter.text?.toLowerCase();

    for (const ctrl of snap.controls) {
      if (filter.id && ctrl.id !== filter.id) continue;
      if (filter.role && ctrl.role !== filter.role) continue;
      if (filter.name && ctrl.label !== filter.name) continue;
      if (textNeedle) {
        const hay = `${ctrl.label} ${ctrl.value ?? ""} ${ctrl.id ?? ""}`.toLowerCase();
        if (!hay.includes(textNeedle)) {
          const matchingOpts = (ctrl.options ?? []).filter(
            (o) => o.label.toLowerCase().includes(textNeedle) || o.value.toLowerCase().includes(textNeedle),
          );
          for (const opt of matchingOpts) {
            matches.push({ kind: "option", id: ctrl.id, role: "option", label: opt.label, value: opt.value, control: ctrl });
          }
          continue;
        }
      }
      matches.push({ kind: "control", id: ctrl.id, role: ctrl.role, label: ctrl.label, value: ctrl.value, control: ctrl });
    }

    if (!filter.role) {
      for (const inter of snap.interactions) {
        if (filter.id && inter.id !== filter.id) continue;
        if (filter.name && inter.name !== filter.name) continue;
        if (textNeedle) {
          const hay = `${inter.id} ${inter.name} ${inter.label ?? ""} ${inter.description ?? ""}`.toLowerCase();
          if (!hay.includes(textNeedle)) continue;
        }
        matches.push({ kind: "interaction", id: inter.id, label: inter.label ?? inter.name, interaction: inter });
      }
    }
    return matches;
  };

  const runOne = (step: AgentStep): AgentStepResult => {
    if (options.allow && !options.allow(step)) {
      return { ok: false, blocked: true, step, error: "Blocked by allow policy" };
    }
    const engine = getEngine();
    const fail = (error: string): AgentStepResult => ({ ok: false, step, error });
    const done = (): AgentStepResult => {
      options.onChange?.();
      return { ok: true, step };
    };
    try {
      if (step.type === "action" || step.type === "interact") {
        if (step.type === "interact") renderTree();
        const out =
          step.type === "action"
            ? engine.apply({ type: "action", name: step.name, input: step.input ?? {}, by: "agent", at: now(), seed: seed() })
            : engine.apply({ type: "widget", id: step.id, transition: step.transition, input: step.input ?? {}, at: now(), seed: seed() });
        options.onOutcome?.(out);
        return out.error ? fail(out.error) : done();
      }
      if (step.type === "navigate") {
        const routerFeat = engine.app.features.find((f): f is RouterFeature => Boolean((f as any).router));
        if (!routerFeat) return fail("No router registered");
        const out = engine.apply({
          type: "action",
          name: `${routerFeat.router.name}.${step.replace ? "replace" : "push"}`,
          input: { path: step.path },
          by: "agent",
          at: now(),
          seed: seed(),
        });
        options.onOutcome?.(out);
        return out.error ? fail(out.error) : done();
      }
      const elements = renderTree();
      const allowed =
        step.type === "press"
          ? new Set(["Press", "Link"])
          : step.type === "type"
            ? new Set(["Input", "TextArea"])
            : step.type === "choose"
              ? new Set(["Choice"])
              : undefined;
      const el = findTargetElement(elements, step, allowed);
      if (!el) return fail(`"${step.id ?? step.label}" not found`);
      if (step.type !== "key" && el.props.disabled) return fail(`"${step.id ?? step.label}" is disabled`);
      if (step.type === "press") {
        if (el.type === "Press") el.props.onPress?.({ shift: Boolean(step.shift), mod: Boolean(step.mod), alt: Boolean(step.alt) });
        else el.props.onOpen?.(el.props.href);
      } else if (step.type === "type") {
        el.props.onChange?.(step.text);
        if (step.submit) findTargetElement(renderTree(), step, allowed)?.props.onSubmit?.();
      } else if (step.type === "choose") {
        const opt = optionsOf(el).find((o) => o.value === step.value || o.label === step.value);
        if (!opt) return fail(`Option "${step.value}" not found`);
        el.props.onChange?.(opt.value);
      } else {
        el.props?.onKey?.({
          key: step.key,
          text: step.text ?? (step.key.length === 1 ? step.key : ""),
          shift: Boolean(step.shift),
          mod: Boolean(step.mod),
          alt: Boolean(step.alt),
          control: false,
        });
      }
      return done();
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  };

  return {
    snapshot,
    query,
    act(steps) {
      const list = Array.isArray(steps) ? steps : [steps];
      return list.map(runOne);
    },
  };
}

/**
 * Registers coarse WebMCP tools (`doomed_snapshot`, `doomed_query`, `doomed_act`) onto a browser's
 * `document.modelContext` or `navigator.modelContext`, matching current Chrome WebMCP (`AbortSignal`
 * lifetime cleanup + `readOnlyHint` annotations) with fallback to legacy `unregisterTool()`.
 * Returns an idempotent cleanup function that unregisters all registered tools.
 */
export function registerWebMcpTools(agent: DoomedAgent, target?: WebMcpModelContext | null): () => void {
  const ctx: WebMcpModelContext | undefined =
    target ??
    (globalThis as any).document?.modelContext ??
    (globalThis as any).navigator?.modelContext;
  if (!ctx || typeof ctx.registerTool !== "function") return () => {};

  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const registerOptions = controller ? { signal: controller.signal } : undefined;
  const tools: WebMcpToolRegistration[] = [
    {
      name: "doomed_snapshot",
      description:
        "Read-only semantic snapshot of the live Doomed app: visible screen Markdown, state, route, controls with ARIA state, interactions, and actions.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => agent.snapshot(),
    },
    {
      name: "doomed_query",
      description: "Read-only search for visible controls, interactions, or options by text, ARIA role, id, or name.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Exact element or interaction ID." },
          role: { type: "string", description: "ARIA role (e.g. button, textbox, radiogroup, tab, link)." },
          text: { type: "string", description: "Case-insensitive substring match against label, value, id, or option text." },
          name: { type: "string", description: "Exact control label or interaction name." },
        },
      },
      annotations: { readOnlyHint: true },
      execute: (args: AgentQuery = {}) => ({ matches: agent.query(args ?? {}) }),
    },
    {
      name: "doomed_act",
      description:
        "Execute one or more structured UI steps (press, type, choose, interact, action, navigate, key) against the live Doomed app and return step results plus the updated snapshot.",
      inputSchema: {
        type: "object",
        required: ["steps"],
        properties: {
          steps: {
            type: "array",
            description: "Ordered list of UI steps to execute.",
            items: {
              type: "object",
              required: ["type"],
              properties: {
                type: {
                  type: "string",
                  enum: ["press", "type", "choose", "interact", "action", "navigate", "key"],
                  description: "Kind of step to execute.",
                },
                label: { type: "string", description: "Semantic label of target control (for press, type, choose, key)." },
                id: { type: "string", description: "Element or interaction ID (for press, type, choose, key; required for interact)." },
                text: { type: "string", description: "Text to enter (required for type; optional character text for key)." },
                submit: { type: "boolean", description: "Submit/press Enter after typing (for type)." },
                value: { type: "string", description: "Option value or label to select (required for choose)." },
                transition: { type: "string", description: "Widget transition name (required for interact)." },
                name: { type: "string", description: "Feature action name like 'feature.action' (required for action)." },
                input: { type: "object", description: "Optional JSON payload for action or interact." },
                path: { type: "string", description: "Route path like '/items/42?tab=logs' (required for navigate)." },
                replace: { type: "boolean", description: "Replace current history entry instead of pushing (for navigate)." },
                key: { type: "string", description: "Key name like 'Enter', 'Escape', 'ArrowDown' (required for key)." },
                shift: { type: "boolean", description: "Hold Shift modifier (for press, key)." },
                mod: { type: "boolean", description: "Hold Cmd/Ctrl modifier (for press, key)." },
                alt: { type: "boolean", description: "Hold Alt/Option modifier (for press, key)." },
              },
            },
          },
        },
      },
      execute: (args: { steps?: AgentStep | AgentStep[] } = {}) => ({
        results: agent.act(args?.steps ?? []),
        snapshot: agent.snapshot(),
      }),
    },
  ];

  for (const tool of tools) {
    try {
      const result = registerOptions ? ctx.registerTool(tool, registerOptions) : ctx.registerTool(tool);
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {}
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    for (const tool of tools) {
      try {
        ctx.unregisterTool?.(tool.name);
      } catch {}
    }
  };
}
