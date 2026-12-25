// One-way W3C Design Tokens (DTCG 2025.10) Format + Color + Resolver importer for Doomed.
// Enforces tier privacy (Blood-style): `primitive.*` tokens resolve aliases internally and are never exported to views.
// Tree-shakable: zero external dependencies; apps not calling `fromDTCG()` pay 0 bytes in web bundles.
import {
  type Color,
  type ColorName,
  type ColorToken,
  type ControlMetrics,
  defineColor,
  type Design,
  type MotionName,
  type RadiusName,
  type SpaceName,
  type TextSize,
} from "../tokens";
import { clamp01, displayP3ToRgb, hslToRgb, linearToRgb, mix, oklabGamutMap, oklchGamutMap, rgbToOklch } from "./color-math";

const MAX_DTCG_DEPTH = 32;
const MAX_ALIAS_HOPS = 128;
const DTCG_REM_PX = 16;

const BUILTIN_COLORS = new Set<string>([
  "background",
  "surfaceLow",
  "surface",
  "surfaceHigh",
  "control",
  "border",
  "borderStrong",
  "text",
  "muted",
  "accent",
  "info",
  "warning",
  "danger",
  "success",
  "contrast",
  "focusRing",
  "keyword",
  "string",
  "number",
  "comment",
  "function",
  "type",
]);
const BUILTIN_SPACE = new Set<string>(["xs", "sm", "md", "lg", "xl"]);
const BUILTIN_TEXT = new Set<string>(["xs", "sm", "md", "lg", "xl"]);
const BUILTIN_RADIUS = new Set<string>(["sm", "md", "lg", "full"]);
const BUILTIN_MOTION = new Set<string>(["fast", "normal", "slow"]);

export type DtcgErrorCode =
  | "invalid-json"
  | "root-not-object"
  | "depth-exceeded"
  | "invalid-key"
  | "mixed-group-and-token"
  | "missing-type"
  | "invalid-value"
  | "invalid-color"
  | "semantic-literal"
  | "unknown-tier"
  | "missing-alias"
  | "alias-type-mismatch"
  | "alias-cycle"
  | "invalid-resolver"
  | "missing-custom-color";

export class DtcgError extends Error {
  readonly code: DtcgErrorCode;
  readonly tokenPath?: string;

  constructor(code: DtcgErrorCode, message: string, tokenPath?: string) {
    super(message);
    this.name = "DtcgError";
    this.code = code;
    this.tokenPath = tokenPath;
  }
}

export type DtcgTier = "primitive" | "semantic" | "component" | "other";

export type DtcgType = "color" | "dimension" | "number" | "duration" | "fontFamily";

/** A W3C DTCG 2025.10 Resolver document (`sets`, `modifiers`, `resolutionOrder`). */
export interface DtcgResolverDocument {
  version: "2025.10" | string;
  name?: string;
  description?: string;
  sets?: Record<string, { sources: readonly (string | Record<string, unknown>)[] }>;
  modifiers?: Record<
    string,
    {
      default?: string;
      contexts: Record<string, readonly (string | Record<string, unknown>)[]>;
    }
  >;
  resolutionOrder: readonly ({ $ref: string } | { type: "set" | "modifier"; name: string; sources?: readonly Record<string, unknown>[] })[];
}

export type DtcgSource = string | Record<string, unknown>;

export type DtcgInput =
  | DtcgSource
  | DtcgResolverDocument
  | {
      light: DtcgSource;
      dark?: DtcgSource;
      palettes?: Record<string, DtcgSource | { light: DtcgSource; dark?: DtcgSource }>;
    };

/** Optional remapping from arbitrary DTCG token paths to Doomed semantic/control targets. */
export interface DtcgMapping {
  /** Maps built-in Doomed color roles (e.g. `{ background: "color.bg.canvas" }`). */
  color?: Partial<Record<ColorName, string>>;
  /** Maps custom color names to DTCG token paths (e.g. `{ brand: "semantic.color.brand" }`). */
  customColors?: Record<string, string>;
  space?: Partial<Record<SpaceName, string>>;
  text?: Partial<Record<TextSize, string>>;
  radius?: Partial<Record<RadiusName, string>>;
  layout?: Partial<Record<"sidebar", string>>;
  motion?: Partial<Record<MotionName, string>>;
  controls?: {
    button?: { paddingX?: string; paddingY?: string; compactPaddingX?: string; compactPaddingY?: string; radius?: string };
    input?: { paddingX?: string; paddingY?: string; width?: string; radius?: string };
    choice?: { paddingX?: string; paddingY?: string; inset?: string; radius?: string };
    focusRing?: { glow?: string; opacity?: string };
    lineHeight?: { text?: string; heading?: string };
  };
}

export interface DtcgOptions<CustomNames extends readonly string[] = readonly string[]> {
  /**
   * When `true` (Blood-style), enforces strict 3-tier hygiene:
   * - only `primitive.*`, `semantic.*`, and `component.*` roots are allowed
   * - `semantic.*` tokens must alias another token (`{primitive.*}`); raw literals throw `DtcgError("semantic-literal")`.
   */
  strictTiers?: boolean;
  /** Explicit list of custom color names expected from the DTCG file; narrows `result.colors` statically. */
  customColors?: CustomNames;
  /** Optional path remapping when importing tokens authored with non-Doomed naming conventions. */
  map?: DtcgMapping;
  /** Name of the theme modifier in a DTCG 2025.10 Resolver document (defaults to `"theme"` or `"mode"`). */
  themeModifier?: string;
  /** Context values for light and dark modes in a Resolver document (defaults to `{ light: "light", dark: "dark" }`). */
  themeContexts?: { light: string; dark: string };
  /** Additional modifier selections applied when resolving a Resolver document (e.g. `{ density: "compact" }`). */
  modifiers?: Record<string, string>;
  /** Optional external file/ref loader for Resolver `$ref` sources pointing to JSON files. */
  loadRef?: (ref: string) => Record<string, unknown>;
}

export interface DtcgResult<CustomNames extends readonly string[] = readonly string[]> {
  /** Ready-to-use Doomed `Design` object (spread into `doomed.config.ts`). */
  design: Design;
  /** Typed `ColorToken` handles for custom semantic colors imported from the DTCG file (never includes `primitive.*`). */
  colors: CustomNames extends readonly [string, ...string[]]
    ? { readonly [K in CustomNames[number]]: ColorToken<K> }
    : Record<string, ColorToken>;
  /** Non-fatal notices (e.g. `$deprecated` tokens or unsupported composite types skipped). */
  warnings: string[];
}

interface RawToken {
  path: string;
  tier: DtcgTier;
  type: string;
  value: unknown;
  isAlias: boolean;
  aliasTarget?: string;
  deprecated?: string | boolean;
}

interface ResolvedColor {
  rgb: number;
  alpha: number;
}

type ResolvedScalar =
  | { kind: "color"; color: ResolvedColor }
  | { kind: "dimension"; px: number }
  | { kind: "number"; value: number }
  | { kind: "duration"; ms: number }
  | { kind: "fontFamily"; family: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseJsonObject(input: DtcgSource): Record<string, unknown> {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new DtcgError("invalid-json", `Invalid DTCG JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!isPlainObject(parsed)) {
    throw new DtcgError("root-not-object", "DTCG document root must be a JSON object.");
  }
  return parsed;
}

function tierOf(path: string): DtcgTier {
  const first = path.split(".")[0];
  if (first === "primitive" || first === "primitives") return "primitive";
  if (first === "semantic" || first === "semantics") return "semantic";
  if (first === "component" || first === "components") return "component";
  return "other";
}

function deepMergeObjects(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const prev = out[key];
    if (isPlainObject(prev) && isPlainObject(value) && !("$value" in value) && !("$value" in prev)) {
      out[key] = deepMergeObjects(prev, value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Resolves DTCG 2025.10 group-level `$extends` references (`{group.path}`) before token extraction. */
function expandExtends(root: Record<string, unknown>, node: Record<string, unknown>, seen = new Set<string>(), depth = 0): Record<string, unknown> {
  if (depth > MAX_DTCG_DEPTH) {
    throw new DtcgError("depth-exceeded", `DTCG nesting exceeds maximum depth of ${MAX_DTCG_DEPTH}.`);
  }
  let base: Record<string, unknown> = node;
  if (typeof node.$extends === "string") {
    const m = /^\{([^{}]+)\}$/.exec(node.$extends.trim());
    if (!m) throw new DtcgError("invalid-value", `Invalid $extends reference "${node.$extends}".`);
    const targetPath = m[1]!;
    if (seen.has(targetPath)) throw new DtcgError("alias-cycle", `Circular $extends group reference involving "${targetPath}".`, targetPath);
    let cur: unknown = root;
    for (const seg of targetPath.split(".")) {
      cur = isPlainObject(cur) ? cur[seg] : undefined;
    }
    if (!isPlainObject(cur)) throw new DtcgError("missing-alias", `Missing $extends target "${targetPath}".`, targetPath);
    const nextSeen = new Set(seen);
    nextSeen.add(targetPath);
    const expandedParent = expandExtends(root, cur, nextSeen, depth + 1);
    const { $extends: _, ...own } = node;
    base = deepMergeObjects(expandedParent, own);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(base)) {
    if (k.startsWith("$") && k !== "$root") {
      out[k] = v;
    } else if (isPlainObject(v) && !("$value" in v)) {
      out[k] = expandExtends(root, v, seen, depth + 1);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function aliasTargetOf(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}") && !trimmed.slice(1, -1).includes("{") && !trimmed.slice(1, -1).includes("}")) {
      return trimmed.slice(1, -1);
    }
  }
  if (isPlainObject(value) && typeof value.$ref === "string" && value.$ref.startsWith("#/")) {
    return value.$ref
      .slice(2)
      .split("/")
      .map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~"))
      .join(".");
  }
  return undefined;
}

const KNOWN_META_KEYS = new Set(["$value", "$type", "$description", "$extensions", "$deprecated", "$root", "$extends", "$schema"]);

function collectTokens(
  node: Record<string, unknown>,
  prefix: string[],
  inheritedType: string | undefined,
  out: Map<string, RawToken>,
  depth = 0,
): void {
  if (depth > MAX_DTCG_DEPTH) {
    throw new DtcgError("depth-exceeded", `DTCG nesting exceeds maximum depth of ${MAX_DTCG_DEPTH}.`, prefix.join("."));
  }
  const groupType = typeof node.$type === "string" ? node.$type : inheritedType;
  const hasValue = "$value" in node;
  const childKeys = Object.keys(node).filter((k) => !k.startsWith("$"));

  for (const key of Object.keys(node)) {
    if (key.startsWith("$")) {
      if (!KNOWN_META_KEYS.has(key)) {
        throw new DtcgError("invalid-key", `Unknown DTCG metadata key "${key}".`, [...prefix, key].join("."));
      }
      continue;
    }
    if (!key || key.includes(".") || key.includes("{") || key.includes("}")) {
      throw new DtcgError("invalid-key", `Invalid DTCG key "${key}".`, [...prefix, key].join("."));
    }
  }

  if (hasValue) {
    if (childKeys.length > 0) {
      throw new DtcgError("mixed-group-and-token", `DTCG node "${prefix.join(".")}" mixes $value with child tokens.`, prefix.join("."));
    }
    const path = prefix.join(".");
    const target = aliasTargetOf(node.$value);
    out.set(path, {
      path,
      tier: tierOf(path),
      type: groupType ?? "",
      value: node.$value,
      isAlias: target !== undefined,
      aliasTarget: target,
      deprecated: typeof node.$deprecated === "string" || typeof node.$deprecated === "boolean" ? node.$deprecated : undefined,
    });
    return;
  }

  // DTCG 2025.10 `$root` token represents the group's own default value at `prefix.join(".")`.
  if ("$root" in node && isPlainObject(node.$root) && "$value" in node.$root) {
    const rootNode = node.$root;
    const path = prefix.join(".");
    const target = aliasTargetOf(rootNode.$value);
    const rootType = typeof rootNode.$type === "string" ? rootNode.$type : groupType ?? "";
    out.set(path, {
      path,
      tier: tierOf(path),
      type: rootType,
      value: rootNode.$value,
      isAlias: target !== undefined,
      aliasTarget: target,
      deprecated: typeof rootNode.$deprecated === "string" || typeof rootNode.$deprecated === "boolean" ? rootNode.$deprecated : undefined,
    });
  }

  for (const key of childKeys) {
    const child = node[key];
    if (!isPlainObject(child)) {
      throw new DtcgError("invalid-value", `DTCG entry "${[...prefix, key].join(".")}" must be a token or group object.`, [...prefix, key].join("."));
    }
    collectTokens(child, [...prefix, key], groupType, out, depth + 1);
  }
}

function parseHexColor(text: string): ResolvedColor | undefined {
  const clean = text.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const expanded = [...clean].map((d) => d + d).join("");
    return { rgb: Number.parseInt(expanded, 16), alpha: 1 };
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return { rgb: Number.parseInt(clean, 16), alpha: 1 };
  }
  if (/^[0-9a-f]{8}$/i.test(clean)) {
    return { rgb: Number.parseInt(clean.slice(0, 6), 16), alpha: Number.parseInt(clean.slice(6, 8), 16) / 255 };
  }
  return undefined;
}

function parseColorValue(value: unknown, path: string): ResolvedColor {
  if (typeof value === "string") {
    const hex = parseHexColor(value);
    if (hex) return hex;
    const oklchMatch = /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(value.trim());
    if (oklchMatch) {
      const rawL = oklchMatch[1]!;
      const l = rawL.endsWith("%") ? Number.parseFloat(rawL) / 100 : Number.parseFloat(rawL);
      const c = Number.parseFloat(oklchMatch[2]!);
      const h = Number.parseFloat(oklchMatch[3]!);
      const rawA = oklchMatch[4];
      const alpha = rawA === undefined ? 1 : rawA.endsWith("%") ? Number.parseFloat(rawA) / 100 : Number.parseFloat(rawA);
      return { rgb: oklchGamutMap(l, c, h), alpha: clamp01(alpha) };
    }
    throw new DtcgError("invalid-color", `Unsupported color string "${value}" at "${path}".`, path);
  }

  if (isPlainObject(value) && typeof value.colorSpace === "string" && Array.isArray(value.components)) {
    const cs = value.colorSpace.toLowerCase();
    const comps = value.components.map((c) => (c === "none" ? 0 : Number(c)));
    if (comps.length < 3 || comps.some((n) => !Number.isFinite(n))) {
      throw new DtcgError("invalid-color", `Invalid DTCG color components at "${path}".`, path);
    }
    const alpha = value.alpha === undefined ? 1 : clamp01(Number(value.alpha));
    const [c0, c1, c2] = comps as [number, number, number];
    switch (cs) {
      case "srgb": {
        const byte = (n: number) => Math.round(clamp01(n) * 255);
        return { rgb: (byte(c0) << 16) | (byte(c1) << 8) | byte(c2), alpha };
      }
      case "srgb-linear":
        return { rgb: linearToRgb(c0, c1, c2), alpha };
      case "display-p3":
        return { rgb: displayP3ToRgb(c0, c1, c2), alpha };
      case "oklch":
        return { rgb: oklchGamutMap(c0, c1, c2), alpha };
      case "oklab":
        return { rgb: oklabGamutMap(c0, c1, c2), alpha };
      case "hsl":
        return { rgb: hslToRgb(c0, c1, c2), alpha };
      default:
        if (typeof value.hex === "string") {
          const fallback = parseHexColor(value.hex);
          if (fallback) return { rgb: fallback.rgb, alpha };
        }
        throw new DtcgError("invalid-color", `Unsupported DTCG colorSpace "${value.colorSpace}" at "${path}".`, path);
    }
  }

  throw new DtcgError("invalid-color", `Invalid color value at "${path}".`, path);
}

function parseDimensionValue(value: unknown, path: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const m = /^(-?[\d.]+)\s*(px|rem)?$/i.exec(value.trim());
    if (m) {
      const n = Number.parseFloat(m[1]!);
      return m[2]?.toLowerCase() === "rem" ? n * DTCG_REM_PX : n;
    }
  }
  if (isPlainObject(value) && typeof value.value === "number" && Number.isFinite(value.value)) {
    const unit = typeof value.unit === "string" ? value.unit.toLowerCase() : "px";
    if (unit === "px") return value.value;
    if (unit === "rem") return value.value * DTCG_REM_PX;
  }
  throw new DtcgError("invalid-value", `Invalid dimension value at "${path}".`, path);
}

function parseDurationValue(value: unknown, path: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const m = /^([\d.]+)\s*(ms|s)$/i.exec(value.trim());
    if (m) {
      const n = Number.parseFloat(m[1]!);
      return m[2]!.toLowerCase() === "s" ? n * 1000 : n;
    }
  }
  if (isPlainObject(value) && typeof value.value === "number" && Number.isFinite(value.value)) {
    const unit = typeof value.unit === "string" ? value.unit.toLowerCase() : "ms";
    if (unit === "ms") return value.value;
    if (unit === "s") return value.value * 1000;
  }
  throw new DtcgError("invalid-value", `Invalid duration value at "${path}".`, path);
}

function parseScalar(token: RawToken, warnings: string[]): ResolvedScalar | undefined {
  switch (token.type) {
    case "color":
      return { kind: "color", color: parseColorValue(token.value, token.path) };
    case "dimension":
      return { kind: "dimension", px: parseDimensionValue(token.value, token.path) };
    case "number": {
      if (typeof token.value !== "number" || !Number.isFinite(token.value)) {
        throw new DtcgError("invalid-value", `Expected finite number at "${token.path}".`, token.path);
      }
      return { kind: "number", value: token.value };
    }
    case "duration":
      return { kind: "duration", ms: parseDurationValue(token.value, token.path) };
    case "fontFamily": {
      const family = Array.isArray(token.value) ? token.value[0] : token.value;
      if (typeof family !== "string" || !family.trim()) {
        throw new DtcgError("invalid-value", `Expected fontFamily string at "${token.path}".`, token.path);
      }
      return { kind: "fontFamily", family };
    }
    case "":
      throw new DtcgError("missing-type", `Token "${token.path}" is missing a $type (directly or inherited from a parent group).`, token.path);
    default:
      warnings.push(`Skipped unsupported DTCG $type "${token.type}" at "${token.path}".`);
      return undefined;
  }
}

interface ResolvedDocument {
  tokens: Map<string, { tier: DtcgTier; scalar: ResolvedScalar }>;
  warnings: string[];
}

function resolveDocument(doc: Record<string, unknown>, strictTiers: boolean): ResolvedDocument {
  const expanded = expandExtends(doc, doc);
  const raw = new Map<string, RawToken>();
  collectTokens(expanded, [], undefined, raw);

  const warnings: string[] = [];
  if (strictTiers) {
    for (const token of raw.values()) {
      if (token.tier === "other") {
        throw new DtcgError("unknown-tier", `Token "${token.path}" is outside primitive.*, semantic.*, and component.* (strictTiers enabled).`, token.path);
      }
      if (token.tier === "semantic" && !token.isAlias) {
        throw new DtcgError("semantic-literal", `Semantic token "${token.path}" must alias a primitive token instead of holding a raw literal.`, token.path);
      }
    }
  }

  // Resolve alias DAG with 3-color DFS cycle detection + exact cycle witness.
  const state = new Map<string, 1 | 2>(); // 1 = visiting, 2 = visited
  const resolved = new Map<string, { tier: DtcgTier; scalar: ResolvedScalar } | undefined>();
  const stack: string[] = [];

  function visit(path: string, hops = 0): { tier: DtcgTier; scalar: ResolvedScalar } | undefined {
    if (resolved.has(path)) return resolved.get(path);
    if (hops > MAX_ALIAS_HOPS) {
      throw new DtcgError("alias-cycle", `Alias resolution exceeded ${MAX_ALIAS_HOPS} hops at "${path}".`, path);
    }
    const token = raw.get(path)!;
    if (token.deprecated) {
      const note = typeof token.deprecated === "string" ? `: ${token.deprecated}` : "";
      warnings.push(`Token "${path}" is marked $deprecated${note}.`);
    }
    state.set(path, 1);
    stack.push(path);

    let result: { tier: DtcgTier; scalar: ResolvedScalar } | undefined;
    if (token.isAlias && token.aliasTarget !== undefined) {
      const target = token.aliasTarget;
      const targetToken = raw.get(target);
      if (!targetToken) {
        throw new DtcgError("missing-alias", `Token "${path}" aliases missing token "${target}".`, path);
      }
      if (state.get(target) === 1) {
        const cycleStart = stack.indexOf(target);
        const cycle = [...stack.slice(cycleStart), target].join(" -> ");
        throw new DtcgError("alias-cycle", `Circular DTCG alias detected: ${cycle}`, path);
      }
      const targetResolved = visit(target, hops + 1);
      if (targetResolved) {
        if (token.type && token.type !== targetResolved.scalar.kind) {
          throw new DtcgError(
            "alias-type-mismatch",
            `Token "${path}" declared $type "${token.type}" but aliases "${target}" of $type "${targetResolved.scalar.kind}".`,
            path,
          );
        }
        result = { tier: token.tier, scalar: targetResolved.scalar };
      }
    } else {
      const scalar = parseScalar(token, warnings);
      if (scalar) result = { tier: token.tier, scalar };
    }

    stack.pop();
    state.set(path, 2);
    resolved.set(path, result);
    return result;
  }

  for (const path of raw.keys()) visit(path);

  const tokens = new Map<string, { tier: DtcgTier; scalar: ResolvedScalar }>();
  for (const [path, entry] of resolved) {
    if (entry) tokens.set(path, entry);
  }
  return { tokens, warnings };
}

function isResolverDocument(value: unknown): value is DtcgResolverDocument {
  return isPlainObject(value) && Array.isArray(value.resolutionOrder);
}

function loadSourceEntry(entry: string | Record<string, unknown>, loadRef?: (ref: string) => Record<string, unknown>): Record<string, unknown> {
  if (typeof entry === "string") {
    if (!loadRef) throw new DtcgError("invalid-resolver", `Resolver source "${entry}" requires options.loadRef to load external files.`);
    return loadRef(entry);
  }
  if ("$ref" in entry && typeof entry.$ref === "string") {
    if (!loadRef) throw new DtcgError("invalid-resolver", `Resolver $ref "${entry.$ref}" requires options.loadRef to load external files.`);
    return loadRef(entry.$ref);
  }
  return entry;
}

function evaluateResolver(
  resolver: DtcgResolverDocument,
  selectedModifiers: Record<string, string>,
  loadRef?: (ref: string) => Record<string, unknown>,
): Record<string, unknown> {
  let merged: Record<string, unknown> = {};
  const applySources = (sources: readonly (string | Record<string, unknown>)[]) => {
    for (const src of sources) {
      merged = deepMergeObjects(merged, loadSourceEntry(src, loadRef));
    }
  };

  for (const step of resolver.resolutionOrder) {
    if ("$ref" in step) {
      const ref = step.$ref;
      if (ref.startsWith("#/sets/")) {
        const name = ref.slice("#/sets/".length);
        const set = resolver.sets?.[name];
        if (!set) throw new DtcgError("invalid-resolver", `Resolver references unknown set "${name}".`);
        applySources(set.sources);
      } else if (ref.startsWith("#/modifiers/")) {
        const name = ref.slice("#/modifiers/".length);
        const mod = resolver.modifiers?.[name];
        if (!mod) throw new DtcgError("invalid-resolver", `Resolver references unknown modifier "${name}".`);
        const ctxName = selectedModifiers[name] ?? mod.default;
        if (!ctxName || !(ctxName in mod.contexts)) {
          throw new DtcgError("invalid-resolver", `Modifier "${name}" has no matching context "${ctxName ?? "(none)"}".`);
        }
        applySources(mod.contexts[ctxName]!);
      } else {
        throw new DtcgError("invalid-resolver", `Unsupported resolver $ref "${ref}".`);
      }
    } else if (step.type === "set") {
      if (step.sources) applySources(step.sources);
      else if (resolver.sets?.[step.name]) applySources(resolver.sets[step.name]!.sources);
      else throw new DtcgError("invalid-resolver", `Unknown inline set "${step.name}".`);
    } else if (step.type === "modifier") {
      const mod = resolver.modifiers?.[step.name];
      if (!mod) throw new DtcgError("invalid-resolver", `Unknown modifier "${step.name}".`);
      const ctxName = selectedModifiers[step.name] ?? mod.default;
      if (!ctxName || !(ctxName in mod.contexts)) {
        throw new DtcgError("invalid-resolver", `Modifier "${step.name}" has no matching context "${ctxName ?? "(none)"}".`);
      }
      applySources(mod.contexts[ctxName]!);
    }
  }
  return merged;
}

const toCamel = (text: string): string => text.replace(/[-_]+([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());

function flattenColor(c: ResolvedColor, bgRgb: number): number {
  return c.alpha >= 1 ? c.rgb : mix(bgRgb, c.rgb, c.alpha);
}

function getColorByPath(doc: ResolvedDocument, path: string, bgRgb: number): number | undefined {
  const entry = doc.tokens.get(path);
  if (!entry || entry.scalar.kind !== "color") return undefined;
  return flattenColor(entry.scalar.color, bgRgb);
}

function getDimensionByPath(doc: ResolvedDocument, path: string): number | undefined {
  const entry = doc.tokens.get(path);
  if (!entry) return undefined;
  if (entry.scalar.kind === "dimension") return entry.scalar.px;
  if (entry.scalar.kind === "number") return entry.scalar.value;
  return undefined;
}

function getDurationByPath(doc: ResolvedDocument, path: string): number | undefined {
  const entry = doc.tokens.get(path);
  if (!entry) return undefined;
  if (entry.scalar.kind === "duration") return entry.scalar.ms;
  if (entry.scalar.kind === "number") return entry.scalar.value;
  return undefined;
}

function stripTierPrefix(path: string): { tier: DtcgTier; rest: string[] } {
  const parts = path.split(".");
  const first = parts[0]!;
  if (first === "primitive" || first === "primitives") return { tier: "primitive", rest: parts.slice(1) };
  if (first === "semantic" || first === "semantics") return { tier: "semantic", rest: parts.slice(1) };
  if (first === "component" || first === "components") return { tier: "component", rest: parts.slice(1) };
  return { tier: "other", rest: parts };
}

function applyComponentControl(controls: ControlMetrics, rest: string[], value: number): boolean {
  const [comp, ...propParts] = rest;
  const prop = toCamel(propParts.join("-"));
  if (comp === "button" || comp === "press") {
    controls.button ??= {};
    if (prop === "padding") {
      controls.button.padding = value;
      return true;
    }
    if (prop === "compactPadding") {
      controls.button.compactPadding = value;
      return true;
    }
    if (prop === "paddingX" || prop === "paddingInline") {
      const prev = typeof controls.button.padding === "object" ? controls.button.padding : { x: 13, y: 7 };
      controls.button.padding = { ...prev, x: value };
      return true;
    }
    if (prop === "paddingY" || prop === "paddingBlock") {
      const prev = typeof controls.button.padding === "object" ? controls.button.padding : { x: 13, y: 7 };
      controls.button.padding = { ...prev, y: value };
      return true;
    }
    if (prop === "compactPaddingX") {
      const prev = typeof controls.button.compactPadding === "object" ? controls.button.compactPadding : { x: 8, y: 4 };
      controls.button.compactPadding = { ...prev, x: value };
      return true;
    }
    if (prop === "compactPaddingY") {
      const prev = typeof controls.button.compactPadding === "object" ? controls.button.compactPadding : { x: 8, y: 4 };
      controls.button.compactPadding = { ...prev, y: value };
      return true;
    }
    if (prop === "radius" || prop === "borderRadius") {
      controls.button.radius = value;
      return true;
    }
  } else if (comp === "input" || comp === "textInput") {
    controls.input ??= {};
    if (prop === "padding") {
      controls.input.padding = value;
      return true;
    }
    if (prop === "paddingX" || prop === "paddingInline") {
      const prev = typeof controls.input.padding === "object" ? controls.input.padding : { x: 13, y: 7 };
      controls.input.padding = { ...prev, x: value };
      return true;
    }
    if (prop === "paddingY" || prop === "paddingBlock") {
      const prev = typeof controls.input.padding === "object" ? controls.input.padding : { x: 13, y: 7 };
      controls.input.padding = { ...prev, y: value };
      return true;
    }
    if (prop === "width") {
      controls.input.width = value;
      return true;
    }
    if (prop === "radius" || prop === "borderRadius") {
      controls.input.radius = value;
      return true;
    }
  } else if (comp === "choice") {
    controls.choice ??= {};
    if (prop === "padding") {
      controls.choice.padding = value;
      return true;
    }
    if (prop === "paddingX" || prop === "paddingInline") {
      const prev = typeof controls.choice.padding === "object" ? controls.choice.padding : { x: 13, y: 7 };
      controls.choice.padding = { ...prev, x: value };
      return true;
    }
    if (prop === "paddingY" || prop === "paddingBlock") {
      const prev = typeof controls.choice.padding === "object" ? controls.choice.padding : { x: 13, y: 7 };
      controls.choice.padding = { ...prev, y: value };
      return true;
    }
    if (prop === "inset") {
      controls.choice.inset = value;
      return true;
    }
    if (prop === "radius" || prop === "borderRadius") {
      controls.choice.radius = value;
      return true;
    }
  } else if (comp === "focusRing") {
    if (prop === "glow" || prop === "opacity") {
      controls.focusRing = { ...controls.focusRing, [prop]: value };
      return true;
    }
  } else if (comp === "lineHeight") {
    controls.lineHeight ??= {};
    if (prop === "text") {
      controls.lineHeight.text = value;
      return true;
    }
    if (prop === "heading") {
      controls.lineHeight.heading = value;
      return true;
    }
  }
  return false;
}

/**
 * Imports a W3C DTCG 2025.10 token file (Format + Color + Resolver modules) or `{ light, dark }` pair
 * into a Doomed `Design` and typed custom `ColorToken` handles.
 *
 * `primitive.*` tokens are kept strictly private for alias resolution and never exposed to views.
 */
export function fromDTCG<const CustomNames extends readonly string[] = readonly string[]>(
  input: DtcgInput,
  options: DtcgOptions<CustomNames> = {},
): DtcgResult<CustomNames> {
  const strictTiers = options.strictTiers ?? false;
  const warnings: string[] = [];

  let lightObj: Record<string, unknown>;
  let darkObj: Record<string, unknown> | undefined;

  if (typeof input === "string") {
    const parsed = parseJsonObject(input);
    if (isResolverDocument(parsed)) {
      const themeMod = options.themeModifier ?? (parsed.modifiers?.theme ? "theme" : parsed.modifiers?.mode ? "mode" : undefined);
      const ctx = options.themeContexts ?? { light: "light", dark: "dark" };
      lightObj = evaluateResolver(parsed, { ...options.modifiers, ...(themeMod ? { [themeMod]: ctx.light } : {}) }, options.loadRef);
      if (themeMod && parsed.modifiers?.[themeMod]?.contexts[ctx.dark]) {
        darkObj = evaluateResolver(parsed, { ...options.modifiers, [themeMod]: ctx.dark }, options.loadRef);
      }
    } else {
      lightObj = parsed;
    }
  } else if (isResolverDocument(input)) {
    const themeMod = options.themeModifier ?? (input.modifiers?.theme ? "theme" : input.modifiers?.mode ? "mode" : undefined);
    const ctx = options.themeContexts ?? { light: "light", dark: "dark" };
    lightObj = evaluateResolver(input, { ...options.modifiers, ...(themeMod ? { [themeMod]: ctx.light } : {}) }, options.loadRef);
    if (themeMod && input.modifiers?.[themeMod]?.contexts[ctx.dark]) {
      darkObj = evaluateResolver(input, { ...options.modifiers, [themeMod]: ctx.dark }, options.loadRef);
    }
  } else if ("light" in input && (typeof input.light === "string" || isPlainObject(input.light))) {
    lightObj = parseJsonObject(input.light as DtcgSource);
    if (input.dark !== undefined) darkObj = parseJsonObject(input.dark as DtcgSource);
  } else {
    lightObj = parseJsonObject(input as DtcgSource);
  }

  const lightDoc = resolveDocument(lightObj, strictTiers);
  const darkDoc = darkObj ? resolveDocument(darkObj, strictTiers) : lightDoc;
  warnings.push(...lightDoc.warnings);
  if (darkDoc !== lightDoc) warnings.push(...darkDoc.warnings);

  // Determine mode background first so semi-transparent colors can composite deterministically.
  const findBg = (doc: ResolvedDocument, fallback: number): number => {
    const mapped = options.map?.color?.background;
    if (mapped) return getColorByPath(doc, mapped, fallback) ?? fallback;
    return (
      getColorByPath(doc, "semantic.color.background", fallback) ??
      getColorByPath(doc, "color.background", fallback) ??
      fallback
    );
  };
  const lightBg = findBg(lightDoc, 0xf5f4f0);
  const darkBg = findBg(darkDoc, 0x121211);

  const color: Partial<Record<ColorName, Color>> = {};
  const customMap: Record<string, ColorToken> = {};
  const space: Partial<Record<SpaceName, number>> = {};
  const text: Partial<Record<TextSize, number>> = {};
  const radius: Partial<Record<RadiusName, number>> = {};
  const layout: Partial<Record<"sidebar", number>> = {};
  const motion: Partial<Record<MotionName, number>> = {};
  const controls: ControlMetrics = {};

  // 1. Apply explicit `options.map` first.
  const map = options.map;
  if (map?.color) {
    for (const [role, path] of Object.entries(map.color) as [ColorName, string][]) {
      const l = getColorByPath(lightDoc, path, lightBg);
      const d = getColorByPath(darkDoc, path, darkBg) ?? l;
      if (l !== undefined && d !== undefined) color[role] = { light: l, dark: d };
    }
  }
  if (map?.customColors) {
    for (const [name, path] of Object.entries(map.customColors)) {
      const l = getColorByPath(lightDoc, path, lightBg);
      const d = getColorByPath(darkDoc, path, darkBg) ?? l;
      if (l !== undefined && d !== undefined) customMap[name] = defineColor(name as never, { light: l, dark: d });
    }
  }
  if (map?.space) {
    for (const [k, path] of Object.entries(map.space) as [SpaceName, string][]) {
      const v = getDimensionByPath(lightDoc, path);
      if (v !== undefined) space[k] = v;
    }
  }
  if (map?.text) {
    for (const [k, path] of Object.entries(map.text) as [TextSize, string][]) {
      const v = getDimensionByPath(lightDoc, path);
      if (v !== undefined) text[k] = v;
    }
  }
  if (map?.radius) {
    for (const [k, path] of Object.entries(map.radius) as [RadiusName, string][]) {
      const v = getDimensionByPath(lightDoc, path);
      if (v !== undefined) radius[k] = v;
    }
  }
  if (map?.layout?.sidebar) {
    const v = getDimensionByPath(lightDoc, map.layout.sidebar);
    if (v !== undefined) layout.sidebar = v;
  }
  if (map?.motion) {
    for (const [k, path] of Object.entries(map.motion) as [MotionName, string][]) {
      const v = getDurationByPath(lightDoc, path);
      if (v !== undefined) motion[k] = v;
    }
  }
  if (map?.controls) {
    const applyMapped = (comp: string, entries: Record<string, string | undefined> | undefined) => {
      if (!entries) return;
      for (const [k, path] of Object.entries(entries)) {
        if (!path) continue;
        const v = getDimensionByPath(lightDoc, path);
        if (v !== undefined) applyComponentControl(controls, [comp, k], v);
      }
    };
    applyMapped("button", map.controls.button);
    applyMapped("input", map.controls.input);
    applyMapped("choice", map.controls.choice);
    applyMapped("focusRing", map.controls.focusRing);
    applyMapped("lineHeight", map.controls.lineHeight);
  }

  // 2. Auto-map canonical `semantic.*` and `component.*` (and unprefixed non-primitive tokens when !strictTiers).
  for (const [path, entry] of lightDoc.tokens) {
    if (entry.tier === "primitive") continue; // Strictly private: never exported to Design or views!
    const { tier, rest } = stripTierPrefix(path);
    if (rest.length === 0) continue;

    if (tier === "component") {
      if (entry.scalar.kind === "dimension" || entry.scalar.kind === "number") {
        const val = entry.scalar.kind === "dimension" ? entry.scalar.px : entry.scalar.value;
        applyComponentControl(controls, rest, val);
      }
      continue;
    }

    const [group, ...nameParts] = rest;
    const key = toCamel(nameParts.join("-"));
    if (group === "color" && entry.scalar.kind === "color" && key) {
      const l = flattenColor(entry.scalar.color, lightBg);
      const darkEntry = darkDoc.tokens.get(path);
      const d = darkEntry?.scalar.kind === "color" ? flattenColor(darkEntry.scalar.color, darkBg) : l;
      if (BUILTIN_COLORS.has(key)) {
        color[key as ColorName] ??= { light: l, dark: d };
      } else if (!(key in customMap)) {
        customMap[key] = defineColor(key as never, { light: l, dark: d });
      }
    } else if ((group === "space" || group === "spacing") && BUILTIN_SPACE.has(key) && entry.scalar.kind === "dimension") {
      space[key as SpaceName] ??= entry.scalar.px;
    } else if ((group === "text" || group === "fontSize") && BUILTIN_TEXT.has(key) && entry.scalar.kind === "dimension") {
      text[key as TextSize] ??= entry.scalar.px;
    } else if (group === "radius" && BUILTIN_RADIUS.has(key) && entry.scalar.kind === "dimension") {
      radius[key as RadiusName] ??= entry.scalar.px;
    } else if (group === "layout" && key === "sidebar" && entry.scalar.kind === "dimension") {
      layout.sidebar ??= entry.scalar.px;
    } else if (group === "motion" && BUILTIN_MOTION.has(key) && entry.scalar.kind === "duration") {
      motion[key as MotionName] ??= entry.scalar.ms;
    }
  }

  // 3. Parse-don't-validate check for declared `options.customColors`.
  if (options.customColors) {
    for (const expected of options.customColors) {
      if (!(expected in customMap)) {
        throw new DtcgError(
          "missing-custom-color",
          `Expected custom color "${expected}" was not found in the DTCG tokens (semantic.color.${expected} or map.customColors.${expected}).`,
          `semantic.color.${expected}`,
        );
      }
    }
  }

  const customList = Object.values(customMap);
  const palettes: Design["palettes"] = {};
  if (typeof input !== "string" && !isResolverDocument(input) && "palettes" in input && input.palettes) {
    for (const [palName, palSource] of Object.entries(input.palettes)) {
      const sub = fromDTCG(palSource, { ...options, customColors: undefined });
      warnings.push(...sub.warnings.map((w) => `palettes.${palName}: ${w}`));
      const palCustom = Object.values(sub.colors);
      palettes[palName] = {
        ...sub.design.color,
        ...(palCustom.length > 0 && { custom: palCustom }),
      };
    }
  }
  // Single-mode DTCG inputs (no dark variant or Resolver dark context) lock `theme` to their detected polarity
  // so light tokens don't mix with dark default surfaces (or vice versa) on OS theme switch.
  const singleTheme = darkObj === undefined ? (rgbToOklch(lightBg).l < 0.5 ? ("dark" as const) : ("light" as const)) : undefined;
  const design: Design = {
    ...(singleTheme !== undefined && { theme: singleTheme }),
    ...(Object.keys(color).length > 0 && { color }),
    ...(customList.length > 0 && { customColors: customList }),
    ...(Object.keys(space).length > 0 && { space }),
    ...(Object.keys(text).length > 0 && { text }),
    ...(Object.keys(radius).length > 0 && { radius }),
    ...(Object.keys(layout).length > 0 && { layout }),
    ...(Object.keys(motion).length > 0 && { motion }),
    ...(Object.keys(controls).length > 0 && { controls }),
    ...(Object.keys(palettes).length > 0 && { palettes }),
  };

  return {
    design,
    colors: Object.freeze(customMap) as DtcgResult<CustomNames>["colors"],
    warnings,
  };
}
