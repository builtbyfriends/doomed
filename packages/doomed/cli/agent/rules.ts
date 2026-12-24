// Lexical TS/TSX rule checker: catches non-replayable APIs, strict-AOT hazards, layer violations,
// and oversized files without false positives in comments or string literals.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type RuleId =
  | "no-clock"
  | "no-random"
  | "no-raw-network"
  | "no-imperative-timer"
  | "no-async"
  | "no-react"
  | "no-hooks"
  | "no-aot-dynamic"
  | "no-console-log"
  | "layer-pure-component"
  | "layer-screen-composition"
  | "tautological-check"
  | "max-lines";

export interface RuleViolation {
  rule: RuleId;
  file: string;
  line: number;
  snippet: string;
  correction: string;
  fixExample: string;
  guideTopic: string;
}

const RULE_REMEDIATION: Record<RuleId, { guideTopic: string; fixExample: string }> = {
  "no-clock": {
    guideTopic: "sync",
    fixExample: "run: (s, input, { now }) => { s.updatedAt = now; }",
  },
  "no-random": {
    guideTopic: "sync",
    fixExample: "run: (s, input, { uid, random }) => { mutate.add({ id: uid(), roll: random() }); }",
  },
  "no-raw-network": {
    guideTopic: "sync",
    fixExample: "const sync = defineSync({ collections: { items }, mutators: { save: { input, run: (tx, v) => tx.items.put(v) } } });",
  },
  "no-imperative-timer": {
    guideTopic: "ui",
    fixExample: "timers: { tick: { every: (s) => (s.active ? 1000 : null), run: (s, { now }) => { s.last = now; } } }",
  },
  "no-async": {
    guideTopic: "sync",
    fixExample: "actions: { save: { run: (s, _, { mutate }) => { mutate.save({ id: s.id }); } } }",
  },
  "no-react": {
    guideTopic: "ui",
    fixExample: 'import { feature, Stack, Text, Press, text } from "doomed";',
  },
  "no-hooks": {
    guideTopic: "ui",
    fixExample: 'feature("search", { state: { query: text() }, actions: { set: { input: { q: text() }, run: (s, { q }) => { s.query = q; } } }, ... })',
  },
  "no-aot-dynamic": {
    guideTopic: "cli",
    fixExample: "Replace eval()/new Function()/Function.prototype.toString with static switch/map dispatch.",
  },
  "no-console-log": {
    guideTopic: "testing",
    fixExample: "Remove console.log and inspect live/replay state with `doomed log` or `doomed state <feature>`.",
  },
  "layer-pure-component": {
    guideTopic: "interactions",
    fixExample: 'export const Picker = defineInteraction("picker", { state: { ...popupFields() }, transitions: { ... }, view: (s, send, p) => ... });',
  },
  "layer-screen-composition": {
    guideTopic: "interactions",
    fixExample: 'export const HomeScreen = screen("home", { path: "/", view: ({ navigate }) => <Stack><Tasks /></Stack> });',
  },
  "tautological-check": {
    guideTopic: "testing",
    fixExample: 'checks: { "count stays non-negative": (s) => s.count >= 0 }',
  },
  "max-lines": {
    guideTopic: "ui",
    fixExample: "Split independent state into a sibling feature (wired via `uses: { Other }`) or extract pure JSX into `src/components/`.",
  },
};

interface Token {
  kind: "ident" | "string" | "punct";
  value: string;
  line: number;
}

/** An agent has to read a file to change it. */
const MAX_LINES = 300;
const REACT_HOOKS = new Set(["useState", "useEffect", "useReducer", "useMemo", "useRef", "useCallback", "useContext"]);
const CONSOLE_DEBUG = new Set(["log", "debug", "trace"]);
const AOT_BANNED_FUNCS = new Set(["eval"]);

const isIdentStart = (ch: string | undefined) => ch !== undefined && /[A-Za-z_$]/.test(ch);
const isIdentPart = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

/** Tokenizes TS/TSX while stripping comments, string contents, and JSX text cleanly (still lexing `${...}` expressions). */
export function tokenizeTs(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;
  const templateBraceDepths: number[] = [];
  let braceDepth = 0;

  const advance = () => {
    const ch = source[i++]!;
    if (ch === "\n") line++;
    return ch;
  };

  const scanTemplateChunk = () => {
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        advance();
        if (i < n) advance();
        continue;
      }
      if (ch === "`") {
        advance();
        return;
      }
      if (ch === "$" && source[i + 1] === "{") {
        advance();
        advance();
        templateBraceDepths.push(braceDepth);
        braceDepth++;
        tokens.push({ kind: "punct", value: "{", line });
        return;
      }
      advance();
    }
  };

  while (i < n) {
    const ch = source[i]!;
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      while (i < n && source[i] !== "\n") advance();
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      advance();
      advance();
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) advance();
      if (i < n) {
        advance();
        advance();
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const startLine = line;
      const quote = advance();
      let str = "";
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\") {
          advance();
          if (i < n) str += advance();
          continue;
        }
        str += advance();
      }
      if (i < n) advance();
      tokens.push({ kind: "string", value: str, line: startLine });
      continue;
    }
    if (ch === "`") {
      advance();
      scanTemplateChunk();
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      tokens.push({ kind: "punct", value: "{", line });
      advance();
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      tokens.push({ kind: "punct", value: "}", line });
      advance();
      if (templateBraceDepths.length > 0 && templateBraceDepths.at(-1) === braceDepth) {
        templateBraceDepths.pop();
        scanTemplateChunk();
      }
      continue;
    }
    if (isIdentStart(ch)) {
      const startLine = line;
      let ident = "";
      while (i < n && isIdentPart(source[i])) ident += advance();
      tokens.push({ kind: "ident", value: ident, line: startLine });
      continue;
    }
    tokens.push({ kind: "punct", value: ch, line });
    advance();
  }
  return tokens;
}

/** Analyzes a single source string and returns structured rule violations. */
export function checkSourceRules(file: string, source: string): RuleViolation[] {
  const lines = source.trimEnd().split("\n");
  const isTest = /\.test\.tsx?$/.test(file);
  const normFile = file.replaceAll("\\", "/");
  const isComponentLayer = /(^|\/)components\//.test(normFile);
  const isScreenLayer = /(^|\/)screens\//.test(normFile);
  const tokens = tokenizeTs(source);
  const violations: RuleViolation[] = [];
  const seen = new Set<string>();

  const report = (rule: RuleId, line: number, correction: string) => {
    const key = `${rule}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    const meta = RULE_REMEDIATION[rule];
    violations.push({
      rule,
      file,
      line,
      snippet: (lines[line - 1] ?? "").trim(),
      correction,
      fixExample: meta.fixExample,
      guideTopic: meta.guideTopic,
    });
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    const next2 = tokens[i + 2];
    const next3 = tokens[i + 3];
    const isMemberProp = prev?.kind === "punct" && prev.value === ".";

    if (tok.kind !== "ident") continue;

    // 1. Non-replayable time
    if (tok.value === "Date" && !isMemberProp && next?.value === "." && next2?.value === "now" && next3?.value === "(") {
      report("no-clock", tok.line, "Use `now` from the third argument of the action or mutator");
    } else if (tok.value === "new" && next?.kind === "ident" && next.value === "Date" && next2?.value === "(") {
      report("no-clock", tok.line, "Use `now` from the third argument of the action or mutator");
    } else if (tok.value === "performance" && !isMemberProp && next?.value === "." && next2?.value === "now" && next3?.value === "(") {
      report("no-clock", tok.line, "Use `now` from the third argument of the action or mutator");
    }

    // 2. Non-replayable randomness
    if (tok.value === "Math" && !isMemberProp && next?.value === "." && next2?.value === "random" && next3?.value === "(") {
      report("no-random", tok.line, "Use `random()` or `uid()` from the third argument of the action");
    } else if (tok.value === "randomUUID" && next?.value === "(") {
      report("no-random", tok.line, "Use `random()` or `uid()` from the third argument of the action");
    }

    // 3. Raw network calls
    if (!isMemberProp && tok.value === "fetch" && next?.value === "(") {
      report("no-raw-network", tok.line, "Use `defineSync` collections, mutators, and presence instead of raw network calls");
    } else if (!isMemberProp && (tok.value === "XMLHttpRequest" || (tok.value === "WebSocket" && next?.value === "("))) {
      report("no-raw-network", tok.line, "Use `defineSync` collections, mutators, and presence instead of raw network calls");
    }

    // 4. Imperative timers
    if (!isMemberProp && (tok.value === "setTimeout" || tok.value === "setInterval") && next?.value === "(") {
      report("no-imperative-timer", tok.line, "Declare a timer in the feature's `timers` block");
    }

    // 5. Async / await (ignore property names like `.async` or object keys `async:`)
    if (!isMemberProp && (tok.value === "async" || tok.value === "await") && next?.value !== ":" && next?.value !== "?") {
      report("no-async", tok.line, "App code never waits. Use `defineSync` mutators for server mutations");
    }

    // 6. React / TanStack imports & hooks
    if (tok.value === "from" && next?.kind === "string" && /^(react($|\/)|@tanstack\/)/.test(next.value)) {
      report("no-react", tok.line, "Doomed doesn't use React. Put UI state in feature state and shared data in `defineSync`");
    }
    if (!isMemberProp && REACT_HOOKS.has(tok.value) && next?.value === "(") {
      report("no-hooks", tok.line, "Doomed has no hooks. Put UI state in feature state and shared data in `defineSync`");
    }

    // 7. Strict AOT build hazards
    if (!isMemberProp && AOT_BANNED_FUNCS.has(tok.value) && next?.value === "(") {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip the JS interpreter; avoid `eval()`");
    } else if (tok.value === "new" && next?.kind === "ident" && next.value === "Function" && next2?.value === "(") {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip the JS interpreter; avoid `new Function()`");
    } else if (
      tok.value === "Function" &&
      !isMemberProp &&
      next?.value === "." &&
      next2?.value === "prototype" &&
      next3?.value === "." &&
      tokens[i + 4]?.value === "toString"
    ) {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip function source strings; avoid `Function.prototype.toString`");
    }

    // 8. Stray debug logs in non-test app code
    if (!isTest && !isMemberProp && tok.value === "console" && next?.value === "." && next2?.kind === "ident" && CONSOLE_DEBUG.has(next2.value) && next3?.value === "(") {
      report("no-console-log", tok.line, "Remove debug `console." + next2.value + "` from app code; inspect state with `doomed log` or `doomed state`");
    }

    // 9. Layer contract: components/ allows pure views & defineInteraction, not feature()/defineSync();
    // screens/ composes features via screen() without declaring defineSync() directly.
    if (isComponentLayer && !isMemberProp && (tok.value === "feature" || tok.value === "defineSync") && next?.value === "(") {
      report(
        "layer-pure-component",
        tok.line,
        "Components under `components/` must be pure views or `defineInteraction()` primitives without `feature()` or `defineSync()`",
      );
    }
    if (isScreenLayer && !isMemberProp && tok.value === "defineSync" && next?.value === "(") {
      report(
        "layer-screen-composition",
        tok.line,
        "Screens under `screens/` compose features via `screen()`; declare `defineSync()` in `sync.ts` or feature modules instead",
      );
    }
  }

  // 10. Anti-reward-hacking lint: reject vacuous/tautological `checks: { ... }` invariants
  if (!isTest) {
    inspectTautologicalChecks(tokens, report);
  }

  if (lines.length > MAX_LINES && !isTest) {
    const meta = RULE_REMEDIATION["max-lines"];
    violations.push({
      rule: "max-lines",
      file,
      line: lines.length,
      snippet: `${file} has ${lines.length} lines, and the limit is ${MAX_LINES}`,
      correction: "Move part of its state to another feature, or part of its view to a component",
      fixExample: meta.fixExample,
      guideTopic: meta.guideTopic,
    });
  }

  return violations;
}

/**
 * Inspects `checks: { ... }` object blocks for vacuous or tautological invariants that AI agents
 * sometimes emit to satisfy verification without testing real domain constraints:
 * - constant literal `true` / `!false`
 * - ignoring all declared parameters (no reference to state/db/uses/derived)
 * - reflexive comparisons (`s.x === s.x`, `s.x >= s.x`)
 * - `|| true` short-circuits
 * - redundant primitive `typeof s.x === "number"|"string"|"boolean"` checks (already enforced by Doomed fields)
 */
function inspectTautologicalChecks(
  tokens: Token[],
  report: (rule: RuleId, line: number, correction: string) => void,
): void {
  const findMatching = (openIdx: number, openCh: string, closeCh: string): number => {
    let depth = 0;
    for (let k = openIdx; k < tokens.length; k++) {
      const v = tokens[k]!.value;
      if (v === openCh) depth++;
      else if (v === closeCh) {
        depth--;
        if (depth === 0) return k;
      }
    }
    return -1;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.kind !== "ident" || tok.value !== "checks") continue;
    if (tokens[i + 1]?.value !== ":" || tokens[i + 2]?.value !== "{") continue;
    const prev = tokens[i - 1];
    if (prev && prev.value !== "," && prev.value !== "{" && prev.value !== ";") continue;

    const blockStart = i + 2;
    const blockEnd = findMatching(blockStart, "{", "}");
    if (blockEnd === -1) continue;

    // Scan top-level entries inside `checks: { ... }`
    let p = blockStart + 1;
    while (p < blockEnd) {
      if (tokens[p]!.value === ",") {
        p++;
        continue;
      }
      const keyTok = tokens[p]!;
      const entryLine = keyTok.line;
      let cursor = p + 1;
      if (tokens[cursor]?.value === ":") cursor++;

      // Find end of this check property value at depth 0
      let entryEnd = cursor;
      let braceD = 0;
      let parenD = 0;
      let bracketD = 0;
      while (entryEnd < blockEnd) {
        const v = tokens[entryEnd]!.value;
        if (v === "{") braceD++;
        else if (v === "}") braceD--;
        else if (v === "(") parenD++;
        else if (v === ")") parenD--;
        else if (v === "[") bracketD++;
        else if (v === "]") bracketD--;
        else if (v === "," && braceD === 0 && parenD === 0 && bracketD === 0) break;
        entryEnd++;
      }

      const fnTokens = tokens.slice(cursor, entryEnd);
      if (fnTokens.length > 0) {
        const reason = detectTautologyInCheckFn(fnTokens);
        if (reason) report("tautological-check", entryLine, reason);
      }

      p = entryEnd + 1;
    }

    i = blockEnd;
  }
}

function detectTautologyInCheckFn(fnTokens: Token[]): string | undefined {
  // Locate arrow `=>` at paren/brace depth 0 (or method body `{ ... }`)
  let arrowIdx = -1;
  let parenD = 0;
  let braceD = 0;
  for (let i = 0; i < fnTokens.length - 1; i++) {
    const v = fnTokens[i]!.value;
    if (v === "(") parenD++;
    else if (v === ")") parenD--;
    else if (v === "{") braceD++;
    else if (v === "}") braceD--;
    else if (parenD === 0 && braceD === 0 && v === "=" && fnTokens[i + 1]?.value === ">") {
      arrowIdx = i;
      break;
    }
  }
  if (arrowIdx === -1) return undefined;

  const paramTokens = fnTokens.slice(0, arrowIdx);
  let bodyTokens = fnTokens.slice(arrowIdx + 2);
  if (bodyTokens.length === 0) return undefined;

  // Strip surrounding `{ return <expr>; }` block if it's a single return statement
  if (bodyTokens[0]?.value === "{" && bodyTokens.at(-1)?.value === "}") {
    const inner = bodyTokens.slice(1, -1);
    if (inner[0]?.kind === "ident" && inner[0].value === "return") {
      bodyTokens = inner.slice(1);
      if (bodyTokens.at(-1)?.value === ";") bodyTokens = bodyTokens.slice(0, -1);
    }
  }
  // Strip outer parentheses around expression: `((true))`
  while (bodyTokens.length >= 2 && bodyTokens[0]?.value === "(" && bodyTokens.at(-1)?.value === ")") {
    let d = 0;
    let wrapsAll = true;
    for (let k = 0; k < bodyTokens.length - 1; k++) {
      if (bodyTokens[k]!.value === "(") d++;
      else if (bodyTokens[k]!.value === ")") d--;
      if (d === 0) {
        wrapsAll = false;
        break;
      }
    }
    if (!wrapsAll) break;
    bodyTokens = bodyTokens.slice(1, -1);
  }

  // Extract parameter identifiers (skipping type annotations after `:`)
  const params = new Set<string>();
  let inType = false;
  let angleD = 0;
  for (let i = 0; i < paramTokens.length; i++) {
    const t = paramTokens[i]!;
    if (t.value === ":") {
      inType = true;
      continue;
    }
    if (inType) {
      if (t.value === "<") angleD++;
      else if (t.value === ">") angleD = Math.max(0, angleD - 1);
      else if ((t.value === "," || t.value === ")") && angleD === 0) inType = false;
      continue;
    }
    if (t.kind === "ident" && t.value !== "function") {
      // Skip destructured object keys (`{ a: alias }` -> keep `alias`, not `a`)
      if (paramTokens[i + 1]?.value === ":") continue;
      params.add(t.value);
    }
  }

  // 1. Constant boolean literal `true` or `!false`
  if (
    (bodyTokens.length === 1 && bodyTokens[0]!.kind === "ident" && bodyTokens[0]!.value === "true") ||
    (bodyTokens.length === 2 && bodyTokens[0]!.value === "!" && bodyTokens[1]!.value === "false")
  ) {
    return "Check always returns `true` (tautology). Assert a real invariant over feature state or synced collections";
  }

  // 2. Short-circuit `|| true` at top level
  for (let i = 0; i < bodyTokens.length - 2; i++) {
    if (bodyTokens[i]!.value === "|" && bodyTokens[i + 1]!.value === "|" && bodyTokens[i + 2]!.value === "true") {
      return "Check contains `|| true` short-circuit tautology. Remove `|| true` so the invariant can actually fail";
    }
  }

  // 3. No parameter referenced at all (e.g. `() => 1 === 1` or `(s) => MAX > 0`)
  const nonIgnoredParams = [...params].filter((p) => !p.startsWith("_"));
  if (params.size === 0) {
    return "Check takes no state/db parameters and cannot verify live app invariants. Inspect `(s)` or `(s, db)`";
  }
  const refsAnyParam = bodyTokens.some((t, idx) => {
    if (t.kind !== "ident") return false;
    if (bodyTokens[idx - 1]?.value === ".") return false;
    return params.has(t.value);
  });
  if (!refsAnyParam && nonIgnoredParams.length >= 0) {
    return "Check never references any state/db parameter. Assert a real property of state or synced collections";
  }

  // 4. Trivial reflexive comparison (`s.count === s.count`, `s.x >= s.x`, `s.x <= s.x`)
  const reflexiveReason = detectReflexiveComparison(bodyTokens);
  if (reflexiveReason) return reflexiveReason;

  // 5. Redundant whole-body `typeof <expr> === "number"|"string"|"boolean"` (Doomed schemas already enforce field types)
  if (bodyTokens[0]?.kind === "ident" && bodyTokens[0].value === "typeof") {
    let eqIdx = -1;
    for (let i = 1; i < bodyTokens.length - 2; i++) {
      if (bodyTokens[i]!.value === "=" && bodyTokens[i + 1]!.value === "=") {
        eqIdx = i;
        break;
      }
    }
    if (eqIdx > 1) {
      const rhsStart = bodyTokens[eqIdx + 2]?.value === "=" ? eqIdx + 3 : eqIdx + 2;
      const rhs = bodyTokens.slice(rhsStart);
      if (rhs.length === 1 && rhs[0]!.kind === "string" && ["number", "string", "boolean"].includes(rhs[0]!.value)) {
        return `Check only tests \`typeof ... === "${rhs[0]!.value}"\`, which Doomed field schemas already guarantee. Assert a domain invariant instead`;
      }
    }
  }

  return undefined;
}

function detectReflexiveComparison(bodyTokens: Token[]): string | undefined {
  // Split at top-level `===`, `==`, `<=`, `>=`
  let parenD = 0;
  let braceD = 0;
  let bracketD = 0;
  for (let i = 0; i < bodyTokens.length - 1; i++) {
    const v = bodyTokens[i]!.value;
    if (v === "(") parenD++;
    else if (v === ")") parenD--;
    else if (v === "{") braceD++;
    else if (v === "}") braceD--;
    else if (v === "[") bracketD++;
    else if (v === "]") bracketD--;
    if (parenD !== 0 || braceD !== 0 || bracketD !== 0) continue;

    let opLen = 0;
    if (v === "=" && bodyTokens[i + 1]?.value === "=") {
      opLen = bodyTokens[i + 2]?.value === "=" ? 3 : 2;
    } else if ((v === "<" || v === ">") && bodyTokens[i + 1]?.value === "=") {
      opLen = 2;
    }
    if (opLen > 0) {
      const lhs = bodyTokens.slice(0, i).map((t) => `${t.kind}:${t.value}`).join(" ");
      const rhs = bodyTokens.slice(i + opLen).map((t) => `${t.kind}:${t.value}`).join(" ");
      if (lhs.length > 0 && lhs === rhs) {
        return "Check compares an expression to itself (reflexive tautology). Assert a real invariant against a bound or related field";
      }
    }
  }
  return undefined;
}

/** Returns structured rule violations across all app `.ts`/`.tsx` files in `directory`. */
export function inspectRules(directory: string): RuleViolation[] {
  const files = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => /\.tsx?$/.test(file) && file !== "api.ts" && !file.includes("node_modules"))
    .sort();
  return files.flatMap((file) => checkSourceRules(file, readFileSync(join(directory, file), "utf8")));
}

/** Formats structured violations into human/agent-readable strings with copy-paste fix hints. */
export function formatRuleViolations(violations: RuleViolation[]): string[] {
  return violations.map((v) =>
    v.rule === "max-lines"
      ? `${v.snippet}\n    ${v.correction}\n    fix: ${v.fixExample} (see: doomed guide ${v.guideTopic})`
      : `${v.file}:${v.line} ${v.snippet}\n    ${v.correction}\n    fix: ${v.fixExample} (see: doomed guide ${v.guideTopic})`,
  );
}

/** Returns each broken rule, with the file, the line and the correction. */
export function brokenRules(directory: string): string[] {
  return formatRuleViolations(inspectRules(directory));
}
