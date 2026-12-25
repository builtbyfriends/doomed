// UI-SDK Runtime Agent Bridge (`createAgent`) + WebMCP Tool Registration (`registerWebMcpTools`).
// Gives AI agents a structured, policy-gated `snapshot() / query() / act()` API directly over Doomed's
// deterministic Engine & Element tree — with zero DOM scraping or screenshot round-trips.
import type { InteractionInfo } from "../kit/behaviors";
import type { Engine, Outcome } from "../engine";
import type { Element } from "../feature";
import { describeShape } from "@doomed/protocol/fields";
import { screenMarkdown, toMarkdown } from "../inspect";
import type { RouterFeature } from "../router";
import { findGroup, isPrivate, optionsOf, textOf } from "../screen";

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

/** Which control a step is for. */
export interface AgentTarget {
  label?: string;
  id?: string;
  /** Only in the group with this label or id. */
  within?: string;
  /** Which one, if several have the label. 1 is the first. */
  nth?: number;
}

export type AgentStep =
  | ({ type: "press"; shift?: boolean; mod?: boolean; alt?: boolean } & AgentTarget)
  | ({ type: "type"; text: string; submit?: boolean } & AgentTarget)
  | ({ type: "choose"; value: string } & AgentTarget)
  | { type: "interact"; id: string; transition: string; input?: any }
  | { type: "action"; name: string; input?: any }
  | { type: "navigate"; path: string; replace?: boolean }
  | ({ type: "key"; key: string; text?: string; shift?: boolean; mod?: boolean; alt?: boolean } & AgentTarget);

export interface AgentStepResult {
  ok: boolean;
  step: AgentStep;
  blocked?: boolean;
  /** It didn't run, because a step before it failed. */
  skipped?: boolean;
  error?: string;
  /** Checks of the app that fail after this step. */
  failedChecks?: string[];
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
  /** With `within`, only the screen and the controls of the group with that label or id. */
  snapshot(scope?: { within?: string }): AgentSnapshot;
  query(filter?: AgentQuery): AgentQueryMatch[];
  /** Runs the steps in order, and stops at the first one that fails. */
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
    if (el.type === "Overlay" && !el.props.open) continue;
    out.push(el);
    if (Array.isArray(el.props?.children)) collectElements(el.props.children, out);
  }
  return out;
}

const isOpenModal = ({ type, props }: Element): boolean => type === "Overlay" && props.open && (props.kind ?? "modal") === "modal";

/** What someone can use now. With a dialog open, that is the dialog, and what opened after it. */
function reachable(elements: Element[]): { elements: Element[]; dialog?: Element } {
  const all = collectElements(elements);
  const at = all.findLastIndex(isOpenModal);
  if (at === -1) return { elements };
  const dialog = all[at]!;
  const inside = new Set(collectElements([dialog]));
  const above = all.filter((el, index) => el.type === "Overlay" && !inside.has(el) && (index > at || el.props.kind === "toast"));
  return { elements: [dialog, ...above], dialog };
}

const groupIn = (elements: Element[], within: string): Element => collectElements(elements).find(({ props }) => props?.id === within) ?? findGroup(elements, within);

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
      ctrl.value = isPrivate(p) ? (p.value ? "[redacted]" : "") : String(p.value ?? "");
    } else if (el.type === "Choice") {
      ctrl.value = String(p.value ?? "");
      ctrl.options = optionsOf(el);
    }
    out.push(ctrl);
  }
  return out;
}

/** A message for an agent must not list thousands of labels. */
const MAX_LABELS = 30;

const labelOf = (el: Element): string => String(el.props?.label ?? (Array.isArray(el.props?.children) ? textOf(el) : ""));

/** The one control that a step means. If it isn't clear which one, the error says what to add. */
function findTarget(elements: Element[], target: AgentTarget, fits: (el: Element) => boolean): Element {
  const { id, label, within, nth } = target;
  const now = reachable(elements);
  const place = within === undefined ? "" : ` in "${within}"`;
  const all = collectElements(within === undefined ? now.elements : [groupIn(now.elements, within)]).filter(fits);
  const covered = now.dialog ? `. "${now.dialog.props.label}" is open, and only what is in it can be used` : "";
  if (id !== undefined) {
    const found = all.find((el) => el.props?.id === id);
    if (!found) throw new Error(`No control has the id "${id}"${place}${covered}`);
    return found;
  }
  if (label === undefined) throw new Error("Say which control with `label` or `id`");
  const same = all.filter((el) => labelOf(el) === label);
  const isSimilar = (name: string) => name.toLowerCase().includes(label.toLowerCase());
  const found = same.length > 0 ? same : all.filter((el) => isSimilar(labelOf(el)));
  if (nth !== undefined && found.length > 0 && !found[nth - 1]) throw new Error(`Only ${found.length} with the label "${label}"${place}`);
  if (nth === undefined && found.length > 1) {
    const names = same.length > 0 ? "" : `: ${[...new Set(found.map(labelOf))].slice(0, MAX_LABELS).join(", ")}`;
    throw new Error(`${found.length} have the label "${label}"${place}${names}. Say which with \`within\`, \`nth\` or \`id\``);
  }
  const match = found[(nth ?? 1) - 1];
  if (match) return match;
  const known = [...new Set(all.map(labelOf).filter(Boolean))];
  const more = known.length > MAX_LABELS ? ` and ${known.length - MAX_LABELS} more` : "";
  throw new Error(`No control is labeled "${label}"${place}. Labels: ${known.slice(0, MAX_LABELS).join(", ") || "none"}${more}${covered}`);
}

const isType = (...types: string[]) => (el: Element): boolean => types.includes(el.type);
const FITS = {
  press: isType("Press", "Link"),
  type: isType("Input", "TextArea"),
  choose: (el: Element) => el.type === "Choice" || (el.type === "Press" && el.props.a11y?.role === "combobox"),
  key: (el: Element) => Boolean(el.props?.onKey),
};

/**
 * Creates a UI-SDK-compatible runtime Agent Bridge (`snapshot`, `query`, `act`) directly over a Doomed `Engine`.
 * Supports a getter `() => Engine` so Web HMR hot-swaps automatically bind to the latest live Engine.
 */
export function createAgent(engineOrGetter: Engine | (() => Engine), options: AgentOptions = {}): DoomedAgent {
  const getEngine = typeof engineOrGetter === "function" ? engineOrGetter : () => engineOrGetter;
  const now = options.now ?? (() => Date.now());
  const seed = options.seed ?? (() => 1);

  /** What the actions of the step that runs now said. */
  let outcomes: Outcome[] = [];
  const tell = (out: Outcome): void => {
    outcomes.push(out);
    options.onOutcome?.(out);
  };

  const actFn = (name: string, input: any) => {
    const out = getEngine().apply({ type: "action", name, input, by: "agent", at: now(), seed: seed() });
    tell(out);
  };
  const widgetFn = (id: string, transition: string, input: any) => {
    const out = getEngine().apply({ type: "widget", id, transition, input, at: now(), seed: seed() });
    tell(out);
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

  const snapshot = ({ within }: { within?: string } = {}): AgentSnapshot => {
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
    const shown = within === undefined ? elements : [groupIn(elements, within)];
    return {
      title: engine.app.title,
      ...(route && { route }),
      controls: extractControls(within === undefined ? reachable(elements).elements : shown),
      interactions: engine.interactions(),
      actions,
      markdown: within === undefined ? toMarkdown(engine, elements) : screenMarkdown(shown),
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

  const press = (el: Element, step: { shift?: boolean; mod?: boolean; alt?: boolean } = {}): void => {
    if (el.type === "Link") el.props.onOpen?.(el.props.href);
    else el.props.onPress?.({ shift: Boolean(step.shift), mod: Boolean(step.mod), alt: Boolean(step.alt) });
  };

  const choose = (el: Element, step: AgentTarget & { value: string }): void => {
    if (el.type === "Choice") {
      const options = optionsOf(el);
      const option = options.find(({ value, label }) => value === step.value || label === step.value);
      if (!option) throw new Error(`Option "${step.value}" not found. Options: ${options.map(({ label }) => label).join(", ")}`);
      el.props.onChange?.(option.value);
      return;
    }
    // A `Select` shows its options only while it is open.
    const isOption = (other: Element) => other.type === "Press" && other.props.a11y?.role === "option";
    const before = new Set(collectElements(renderTree()).filter(isOption).map(({ props }) => props.id));
    const wasOpen = Boolean(el.props.a11y.expanded);
    if (!wasOpen) press(el);
    const all = collectElements(renderTree()).filter(isOption);
    const options = wasOpen ? all : all.filter(({ props }) => !before.has(props.id));
    const option = options.find((other) => labelOf(other) === step.value || String(other.props.id ?? "").endsWith(`-${step.value}`));
    if (option && !option.props.disabled) return press(option);
    if (!wasOpen) press(findTarget(renderTree(), step, FITS.choose));
    throw new Error(option ? `Option "${step.value}" is disabled` : `Option "${step.value}" not found. Options: ${options.map(labelOf).join(", ")}`);
  };

  const run = (step: AgentStep): void => {
    const engine = getEngine();
    if (step.type === "interact") {
      renderTree();
      return widgetFn(step.id, step.transition, step.input ?? {});
    }
    if (step.type === "action") return actFn(step.name, step.input ?? {});
    if (step.type === "navigate") {
      const routerFeat = engine.app.features.find((f): f is RouterFeature => Boolean((f as any).router));
      if (!routerFeat) throw new Error("No router registered");
      return actFn(`${routerFeat.router.name}.${step.replace ? "replace" : "push"}`, { path: step.path });
    }
    const el = findTarget(renderTree(), step, FITS[step.type]);
    if (step.type !== "key" && el.props.disabled) throw new Error(`"${step.id ?? step.label}" is disabled`);
    if (step.type === "press") press(el, step);
    else if (step.type === "choose") choose(el, step);
    else if (step.type === "type") {
      el.props.onChange?.(step.text);
      if (step.submit) findTarget(renderTree(), step, FITS.type).props.onSubmit?.();
    } else {
      el.props.onKey({
        key: step.key,
        text: step.text ?? (step.key.length === 1 ? step.key : ""),
        shift: Boolean(step.shift),
        mod: Boolean(step.mod),
        alt: Boolean(step.alt),
        control: false,
      });
    }
  };

  const runOne = (step: AgentStep): AgentStepResult => {
    if (options.allow && !options.allow(step)) return { ok: false, blocked: true, step, error: "Blocked by allow policy" };
    outcomes = [];
    let error: string | undefined;
    try {
      run(step);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    error ??= outcomes.find((out) => out.error)?.error;
    if (!error || outcomes.length > 0) options.onChange?.();
    const failedChecks = outcomes.at(-1)?.failedChecks ?? [];
    return { ok: !error, step, ...(error && { error }), ...(failedChecks.length > 0 && { failedChecks }) };
  };

  return {
    snapshot,
    query,
    act(steps) {
      const list: readonly AgentStep[] = Array.isArray(steps) ? steps : [steps as AgentStep];
      let failed = 0;
      return list.map((step, index) => {
        if (failed) return { ok: false, skipped: true, step, error: `Not run, because step ${failed} failed` };
        const result = runOne(step);
        if (!result.ok) failed = index + 1;
        return result;
      });
    },
  };
}

const [MOST_CONTROLS, MOST_MATCHES, MOST_LINES, MOST_TEXT] = [100, 50, 40, 12_000];

/** A snapshot that an agent can read at once. `more` says what is left out. */
function short(snapshot: AgentSnapshot): AgentSnapshot & { more?: string[] } {
  const more: string[] = [];
  const cut = <T>(all: T[], name: string): T[] => {
    if (all.length > MOST_CONTROLS) more.push(`${MOST_CONTROLS} of ${all.length} ${name}`);
    return all.slice(0, MOST_CONTROLS);
  };
  const controls = cut(snapshot.controls, "controls");
  const interactions = cut(snapshot.interactions, "interactions");
  const actions = cut(snapshot.actions, "actions");
  let { markdown } = snapshot;
  if (markdown.length > MOST_TEXT) {
    more.push(`${MOST_TEXT} of ${markdown.length} characters of the markdown`);
    markdown = markdown.slice(0, markdown.lastIndexOf("\n", MOST_TEXT));
  }
  if (more.length > 0) more.push("Use doomed_query to find something, or doomed_snapshot with `within` for one group");
  return { ...snapshot, controls, interactions, actions, markdown, ...(more.length > 0 && { more }) };
}

/** The lines that came and went, without the ones that only moved. */
function changesBetween(before: string, after: string): { added: string[]; removed: string[]; more?: number } {
  const count = new Map<string, number>();
  for (const line of after.split("\n")) count.set(line, (count.get(line) ?? 0) + 1);
  for (const line of before.split("\n")) count.set(line, (count.get(line) ?? 0) - 1);
  const [added, removed]: [string[], string[]] = [[], []];
  for (const [line, times] of count) if (line.trim()) (times > 0 ? added : removed).push(...Array(Math.abs(times)).fill(line.trim().slice(0, 300)));
  const left = Math.max(0, added.length - MOST_LINES) + Math.max(0, removed.length - MOST_LINES);
  return { added: added.slice(0, MOST_LINES), removed: removed.slice(0, MOST_LINES), ...(left > 0 && { more: left }) };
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
        "Read-only semantic snapshot of the live Doomed app: visible screen Markdown, state, route, controls with ARIA state, interactions, and actions. A long screen is cut, and `more` says what is left out.",
      inputSchema: { type: "object", properties: { within: { type: "string", description: "Only the group with this label or id." } } },
      annotations: { readOnlyHint: true },
      execute: (args: { within?: string } = {}) => short(agent.snapshot({ within: args?.within })),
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
      execute: (args: AgentQuery = {}) => {
        const matches = agent.query(args ?? {});
        return { matches: matches.slice(0, MOST_MATCHES), total: matches.length };
      },
    },
    {
      name: "doomed_act",
      description:
        "Execute one or more structured UI steps (press, type, choose, interact, action, navigate, key) against the live Doomed app. It stops at the first step that fails. Returns the results, and the lines of the screen and the state that changed.",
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
                within: { type: "string", description: "Only in the group with this label or id (for press, type, choose, key)." },
                nth: { type: "integer", description: "Which one, if several have the label. 1 is the first (for press, type, choose, key)." },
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
      execute: (args: { steps?: AgentStep | AgentStep[] } = {}) => {
        const before = agent.snapshot().markdown;
        const results = agent.act(args?.steps ?? []).map(({ step: _, ...result }) => result);
        return { results, changes: changesBetween(before, agent.snapshot().markdown) };
      },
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
