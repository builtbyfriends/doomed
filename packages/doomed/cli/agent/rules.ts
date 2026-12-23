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
