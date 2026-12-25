// Lexical TS/TSX rule checker: catches non-replayable APIs, strict-AOT hazards, layer violations,
// and oversized files without false positives in comments or string literals.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Design } from "@doomed/protocol/tokens";
import { colorAdvice, findCopiedSpace, findSpacers, rawColors, sizeAdvice, usesOf } from "./rules/look";

export type RuleId =
  | "no-clock"
  | "no-random"
  | "no-raw-network"
  | "no-imperative-timer"
  | "no-async"
  | "no-react"
  | "no-hooks"
  | "no-aot-dynamic"
  | "no-aot-shape-mutation"
  | "no-aot-trim-bloat"
  | "no-aot-disk-read"
  | "no-hot-loop-deopt"
  | "no-perf-anti-pattern"
  | "no-console-log"
  | "layer-pure-component"
  | "layer-screen-composition"
  | "tautological-check"
  | "max-lines"
  | "no-spacer"
  | "use-space-token"
  | "repeated-color";

export interface RuleViolation {
  rule: RuleId;
  file: string;
  line: number;
  snippet: string;
  correction: string;
  fixExample: string;
  guideTopic: string;
  /** For `no-spacer`: the component that is only this spacer. */
  component?: string;
  /** Each `file:line` that has the spacer component or the repeated color. */
  uses?: string[];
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
    fixExample: "Replace eval()/new Function()/dynamic import()/Proxy/instanceof Function with static imports, typeof checks, and switch/map dispatch.",
  },
  "no-aot-shape-mutation": {
    guideTopic: "cli",
    fixExample: "Declare every property up front, assign `undefined` instead of `delete obj.prop`, or use a `Map` for dynamic keys.",
  },
  "no-aot-trim-bloat": {
    guideTopic: "cli",
    fixExample: "Remove unused server/WASM/VM/SQL subsystem imports from app code so `bun compile --trim` strips them cleanly.",
  },
  "no-aot-disk-read": {
    guideTopic: "cli",
    fixExample: "Embed static files via ES import / `--asset` or persist state through `defineSync` instead of `node:fs` or `Bun.file()` in app code.",
  },
  "no-hot-loop-deopt": {
    guideTopic: "cli",
    fixExample: "Use indexed `arr[arr.length - 1]`, fixed-shape object literals, hoisted regexes, `placeOfPath(path)`, and outer `try/catch` around loops.",
  },
  "no-perf-anti-pattern": {
    guideTopic: "ui",
    fixExample: "Replace `JSON.parse(JSON.stringify(x))` with `structuredClone(x)` or an explicit monomorphic copy.",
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
  "no-spacer": {
    guideTopic: "ui",
    fixExample: '<Stack direction="row" gap="sm" minHeight={32} end={<Save />}><Title /><Status /></Stack>',
  },
  "use-space-token": {
    guideTopic: "ui",
    fixExample: '<Surface padding={{ x: "md", y: "xs" }}><Stack gap="sm">...</Stack></Surface>',
  },
  "repeated-color": {
    guideTopic: "ui",
    fixExample: 'export const sky = defineColor("sky", { light: 0x1d68c4, dark: 0x6eb0ff }); // design: { customColors: [sky] }, then color={sky}',
  },
};

export interface Token {
  kind: "ident" | "string" | "number" | "punct";
  value: string;
  line: number;
}

/** An agent has to read a file to change it. */
const MAX_LINES = 300;
const MAX_REPEATED_COLOR = 2;
/** How many places a message names. `uses` has all of them. */
const MAX_PLACES = 8;
const REACT_HOOKS = new Set(["useState", "useEffect", "useReducer", "useMemo", "useRef", "useCallback", "useContext"]);
const CONSOLE_DEBUG = new Set(["log", "debug", "trace"]);
const AOT_BANNED_FUNCS = new Set(["eval"]);
const AOT_READONLY_BUILTINS = new Set([
  "Array",
  "Object",
  "String",
  "Number",
  "Boolean",
  "Function",
  "Promise",
  "Map",
  "Set",
  "Date",
  "RegExp",
  "Error",
  "JSON",
  "Math",
  "Reflect",
  "Symbol",
  "console",
]);
const SHAPE_MUTATION_METHODS = new Set(["defineProperty", "defineProperties", "setPrototypeOf"]);
const TRIM_BLOCKER_GLOBALS = new Set(["WebAssembly", "HTMLRewriter", "HeapSnapshot", "CryptoKey", "Temporal"]);
const TRIM_BLOCKER_MODULE_RE = /^((node:)?(vm|inspector|dgram)|bun:(sql|sqlite|s3|redis))$/;
const DISK_FS_MODULE_RE = /^(node:)?fs(\/promises)?$/;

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
    // Without an end on its line, it's an apostrophe in a text.
    if ((ch === "'" || ch === '"') && hasEnd(source, i)) {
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
    if (/\d/.test(ch)) {
      const [value] = /^(0[xob][\da-f_]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)n?/i.exec(source.slice(i, i + 80))!;
      tokens.push({ kind: "number", value, line });
      i += value.length;
      continue;
    }
    tokens.push({ kind: "punct", value: ch, line });
    advance();
  }
  return tokens;
}

function hasEnd(source: string, start: number): boolean {
  for (let i = start + 1; i < source.length && source[i] !== "\n"; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === source[start]) return true;
  }
  return false;
}

/** Analyzes a single source string and returns structured rule violations. */
export function checkSourceRules(file: string, source: string, { design }: { design?: Design } = {}): RuleViolation[] {
  const lines = source.trimEnd().split("\n");
  const isTest = /\.test\.tsx?$/.test(file);
  const normFile = file.replaceAll("\\", "/");
  const isComponentLayer = /(^|\/)components\//.test(normFile);
  const isScreenLayer = /(^|\/)screens\//.test(normFile);
  const tokens = tokenizeTs(source);
  const violations: RuleViolation[] = [];
  const seen = new Set<string>();

  const report = (rule: RuleId, line: number, correction: string, component?: string) => {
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
      ...(component && { component }),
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

    // 7. Strict AOT build hazards (eval, Function, dynamic import/require, Proxy, Reflect.construct, instanceof Function, with)
    if (!isMemberProp && AOT_BANNED_FUNCS.has(tok.value) && next?.value === "(") {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip the JS interpreter; avoid `eval()`");
    } else if (tok.value === "new" && next?.kind === "ident" && next.value === "Function" && next2?.value === "(") {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip the JS interpreter; avoid `new Function()`");
    } else if (!isMemberProp && tok.value === "Function" && next?.value === "(") {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip the JS interpreter; avoid `Function()`");
    } else if (
      tok.value === "Function" &&
      !isMemberProp &&
      next?.value === "." &&
      next2?.value === "prototype" &&
      next3?.value === "." &&
      tokens[i + 4]?.value === "toString"
    ) {
      report("no-aot-dynamic", tok.line, "Strict AOT builds strip function source strings; avoid `Function.prototype.toString`");
    } else if (!isMemberProp && tok.value === "import" && next?.value === "(" && next2?.kind !== "string") {
      report("no-aot-dynamic", tok.line, "Dynamic `import(expr)` fails in strict AOT executables without disk loading; use static string imports");
    } else if (!isMemberProp && tok.value === "require" && next?.value === "(" && next2?.kind !== "string") {
      report("no-aot-dynamic", tok.line, "Dynamic `require(expr)` breaks `$bunfs` AOT bundling; use static ES imports");
    } else if (tok.value === "new" && next?.kind === "ident" && next.value === "Proxy" && next2?.value === "(") {
      report("no-aot-dynamic", tok.line, "`new Proxy()` defeats Bun AOT static object-shape compilation; use explicit typed wrappers");
    } else if (
      !isMemberProp &&
      tok.value === "Reflect" &&
      next?.value === "." &&
      next2?.value === "construct" &&
      next3?.value === "("
    ) {
      report("no-aot-dynamic", tok.line, "`Reflect.construct()` defeats Bun AOT static analysis; instantiate classes directly");
    } else if (tok.value === "instanceof" && next?.kind === "ident" && next.value === "Function") {
      report("no-aot-dynamic", tok.line, "`instanceof Function` triggers conservative Bun `--trim` blocks; use `typeof x === \"function\"`");
    } else if (!isMemberProp && tok.value === "with" && next?.value === "(") {
      report("no-aot-dynamic", tok.line, "`with (...)` is invalid in strict AOT mode; reference object properties explicitly");
    } else if (!isMemberProp && tok.value === "debugger" && next?.value !== ":") {
      report("no-aot-dynamic", tok.line, "Breakpoints (`debugger`) are not supported in Bun 1.5 AOT compiled executables; remove `debugger`");
    } else if (
      !isMemberProp &&
      tok.value === "Bun" &&
      next?.value === "." &&
      next2?.value === "plugin" &&
      next3?.value === "("
    ) {
      report("no-aot-dynamic", tok.line, "Module loader hooks (`Bun.plugin()`) are not supported in Bun 1.5 AOT executables");
    } else if (
      (!isMemberProp && tok.value === "module" && next?.value === "." && next2?.value === "register" && next3?.value === "(") ||
      (!isMemberProp && tok.value === "require" && next?.value === "." && next2?.value === "extensions") ||
      (!isMemberProp && tok.value === "Module" && next?.value === "." && next2?.value === "_load")
    ) {
      report("no-aot-dynamic", tok.line, "Hooking the module loader (`module.register` / `require.extensions` / `Module._load`) is unsupported in Bun 1.5 AOT executables");
    } else if (
      !isMemberProp &&
      (tok.value === "with" || tok.value === "assert") &&
      next?.value === "{" &&
      next2?.value === "type" &&
      next3?.value === ":" &&
      tokens[i + 4]?.kind === "string" &&
      tokens[i + 4]?.value === "macro"
    ) {
      report("no-aot-dynamic", tok.line, "Import macros (`{ type: \"macro\" }`) are not supported in Bun 1.5 AOT executables");
    } else if (!isMemberProp && AOT_READONLY_BUILTINS.has(tok.value) && next?.value === ".") {
      // Built-in objects and prototypes are read-only in Bun 1.5 AOT (`Array.prototype.x = ...` or `JSON.parse = ...`)
      if (
        next2?.value === "prototype" &&
        next3?.value === "." &&
        tokens[i + 4]?.kind === "ident" &&
        tokens[i + 5]?.value === "=" &&
        tokens[i + 6]?.value !== "="
      ) {
        report(
          "no-aot-dynamic",
          tok.line,
          `Mutating built-in \`${tok.value}.prototype.${tokens[i + 4]!.value}\` fails in Bun 1.5 AOT (built-in objects are read-only)`,
        );
      } else if (next2?.kind === "ident" && next3?.value === "=" && tokens[i + 4]?.value !== "=") {
        report(
          "no-aot-dynamic",
          tok.line,
          `Replacing built-in method \`${tok.value}.${next2.value}\` fails in Bun 1.5 AOT (built-in objects are read-only)`,
        );
      }
    }

    // 7b. Bun 1.5 AOT `#changed-shape` object mutations (dictionary-mode deopts)
    // Flags `delete obj.prop` (mutating fixed struct shapes), while permitting bracket `delete record[key]` used by Doomed `record()` state fields.
    if (
      !isMemberProp &&
      tok.value === "delete" &&
      next?.kind === "ident" &&
      next2?.value !== ":" &&
      prev?.value !== "." &&
      prev?.value !== "?"
    ) {
      let end = i + 1;
      let endsWithBracket = false;
      while (end + 1 < tokens.length) {
        const cur = tokens[end + 1]!;
        if (cur.value === "." && tokens[end + 2]?.kind === "ident") {
          endsWithBracket = false;
          end += 2;
        } else if (cur.value === "[") {
          let depth = 0;
          let k = end + 1;
          while (k < tokens.length) {
            if (tokens[k]!.value === "[") depth++;
            else if (tokens[k]!.value === "]") {
              depth--;
              if (depth === 0) break;
            }
            k++;
          }
          endsWithBracket = true;
          end = k;
        } else {
          break;
        }
      }
      if (!endsWithBracket) {
        report("no-aot-shape-mutation", tok.line, "`delete obj.prop` mutates object shape into slow dictionary mode in Bun AOT; assign `undefined` or use a `Map`");
      }
    } else if (
      !isMemberProp &&
      tok.value === "Object" &&
      next?.value === "." &&
      next2?.kind === "ident" &&
      SHAPE_MUTATION_METHODS.has(next2.value) &&
      next3?.value === "("
    ) {
      report(
        "no-aot-shape-mutation",
        tok.line,
        `\`Object.${next2.value}()\` mutates object shape/prototype and defeats Bun AOT struct offsets; declare fixed fields up front`,
      );
    } else if (isMemberProp && tok.value === "__proto__") {
      report("no-aot-shape-mutation", tok.line, "Mutating or reading `.__proto__` invalidates AOT object shapes; use classes or fixed literals");
    }

    // 7c. Bun `--trim` binary bloat triggers in app code (compile.ts UNUSED subsystems)
    if (!isTest) {
      if (!isMemberProp && TRIM_BLOCKER_GLOBALS.has(tok.value) && next?.value !== ":" && next?.value !== "?") {
        report(
          "no-aot-trim-bloat",
          tok.line,
          `Referencing \`${tok.value}\` prevents \`bun compile --trim\` from stripping that subsystem, inflating the binary`,
        );
      } else if (
        (tok.value === "from" && next?.kind === "string" && TRIM_BLOCKER_MODULE_RE.test(next.value)) ||
        (!isMemberProp && tok.value === "require" && next?.value === "(" && next2?.kind === "string" && TRIM_BLOCKER_MODULE_RE.test(next2.value))
      ) {
        const modName = tok.value === "from" ? next!.value : next2!.value;
        report(
          "no-aot-trim-bloat",
          tok.line,
          `Importing \`${modName}\` in app code blocks Bun \`--trim\` and bloats compiled desktop binaries`,
        );
      }

      // 7c-2. Unembedded disk file reads (`node:fs` / `Bun.file()`) in client app code
      if (
        !isMemberProp &&
        tok.value === "Bun" &&
        next?.value === "." &&
        next2?.value === "file" &&
        next3?.value === "("
      ) {
        report(
          "no-aot-disk-read",
          tok.line,
          "Files read with `Bun.file()` are not bundled into `bun compile` executables unless embedded with `--asset`; import assets statically or use `defineSync`",
        );
      } else if (
        (tok.value === "from" && next?.kind === "string" && DISK_FS_MODULE_RE.test(next.value)) ||
        (!isMemberProp && tok.value === "require" && next?.value === "(" && next2?.kind === "string" && DISK_FS_MODULE_RE.test(next2.value))
      ) {
        report(
          "no-aot-disk-read",
          tok.line,
          "Files read via `node:fs` are not included in `bun compile` executables and fail in browsers; embed static assets or use `defineSync`",
        );
      }
    }

    // 7d. General hot-path performance anti-patterns
    if (
      !isTest &&
      !isMemberProp &&
      tok.value === "JSON" &&
      next?.value === "." &&
      next2?.value === "parse" &&
      next3?.value === "(" &&
      tokens[i + 4]?.value === "JSON" &&
      tokens[i + 5]?.value === "." &&
      tokens[i + 6]?.value === "stringify" &&
      tokens[i + 7]?.value === "("
    ) {
      report("no-perf-anti-pattern", tok.line, "Avoid `JSON.parse(JSON.stringify(...))` deep clones; use `structuredClone()` or a typed copy");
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

  // 10. In-loop Bun AOT slow paths & per-iteration performance deopts
  if (!isTest) {
    inspectHotLoopDeopts(tokens, report);
  }

  // 11. Anti-reward-hacking lint: reject vacuous/tautological `checks: { ... }` invariants
  if (!isTest) {
    inspectTautologicalChecks(tokens, report);

    // 11. Empty elements as spacers, and pixels that a token has
    for (const { line, correction, component, sizes } of findSpacers(tokens)) report("no-spacer", line, correction + sizeAdvice(sizes, design), component);
    for (const { line, correction } of findCopiedSpace(tokens, design)) report("use-space-token", line, correction);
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
 * Detects Bun 1.5 AOT slow paths (`--explain`) and per-iteration performance deopts inside `for`/`while`/`do` loops:
 * - `.at()` inside loops (`#call-result` untyped return deopt)
 * - Object literal spread `{ ...x }` inside loops (`#changed-shape` slow write)
 * - `try { ... } catch` inside loops (blocks escape analysis / exception-frame overhead)
 * - `new RegExp(...)` inside loops (recompiles regex every iteration)
 * - `.placeOf(...)` inside loops (O(N^2) tree DFS per node; use `placeOfPath(path)`)
 */
function inspectHotLoopDeopts(
  tokens: Token[],
  report: (rule: RuleId, line: number, correction: string) => void,
): void {
  const n = tokens.length;
  const inLoop = new Uint8Array(n);

  const matchDelim = (openIdx: number, openCh: string, closeCh: string): number => {
    let depth = 0;
    for (let k = openIdx; k < n; k++) {
      const v = tokens[k]!.value;
      if (v === openCh) depth++;
      else if (v === closeCh) {
        depth--;
        if (depth === 0) return k;
      }
    }
    return -1;
  };

  const markRange = (start: number, end: number) => {
    const hi = Math.min(end, n - 1);
    for (let k = Math.max(0, start); k <= hi; k++) inLoop[k] = 1;
  };

  for (let i = 0; i < n; i++) {
    const tok = tokens[i]!;
    if (tok.kind !== "ident") continue;
    const prev = tokens[i - 1];
    if (prev?.kind === "punct" && prev.value === ".") continue;

    if ((tok.value === "for" || tok.value === "while") && tokens[i + 1]?.value === "(") {
      const headerEnd = matchDelim(i + 1, "(", ")");
      if (headerEnd === -1) continue;
      const bodyStart = headerEnd + 1;
      if (bodyStart >= n) continue;
      // Skip `do { ... } while (...);` trailing while
      if (tok.value === "while" && tokens[bodyStart]?.value === ";") continue;
      if (tokens[bodyStart]?.value === "{") {
        const bodyEnd = matchDelim(bodyStart, "{", "}");
        if (bodyEnd !== -1) markRange(bodyStart + 1, bodyEnd - 1);
      } else {
        // Single-statement loop body up to `;` at delimiter depth 0
        let d = 0;
        let end = bodyStart;
        while (end < n) {
          const v = tokens[end]!.value;
          if (v === "(" || v === "[" || v === "{") d++;
          else if (v === ")" || v === "]" || v === "}") d = Math.max(0, d - 1);
          else if (v === ";" && d === 0) break;
          end++;
        }
        markRange(bodyStart, end);
      }
    } else if (tok.value === "do" && tokens[i + 1]?.value === "{") {
      const bodyEnd = matchDelim(i + 1, "{", "}");
      if (bodyEnd !== -1) markRange(i + 2, bodyEnd - 1);
    }
  }

  // Track open delimiters so we can distinguish object-literal `{ ...x }` spreads from `[...x]`, `fn(...x)`,
  // JSX `<Comp {...props} />`, and destructuring `const { ...rest } = obj`.
  const EXPR_PREFIX_PUNCT = new Set(["=", "(", "[", ",", ":", "?", "{", ";", "&", "|", "!"]);
  const EXPR_PREFIX_KW = new Set(["return", "throw", "yield", "case", "of", "in"]);
  const delimStack: { ch: string; isObjectLiteral: boolean }[] = [];

  for (let i = 0; i < n; i++) {
    const tok = tokens[i]!;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    const next2 = tokens[i + 2];

    if (tok.kind === "punct") {
      if (tok.value === "{") {
        let isObj = false;
        const isArrow = prev?.value === ">" && tokens[i - 2]?.value === "=";
        const isDestructureDecl = prev?.kind === "ident" && (prev.value === "const" || prev.value === "let" || prev.value === "var");
        if (!isDestructureDecl && (isArrow || (prev?.kind === "punct" && EXPR_PREFIX_PUNCT.has(prev.value)) || (prev?.kind === "ident" && EXPR_PREFIX_KW.has(prev.value)))) {
          // Exclude destructuring assignment `({ ...rest } = obj)` by checking token after matching `}`.
          const closeIdx = matchDelim(i, "{", "}");
          const afterClose = closeIdx !== -1 ? tokens[closeIdx + 1] : undefined;
          const isAssignDestructure = afterClose?.value === "=" && tokens[closeIdx + 2]?.value !== "=" && tokens[closeIdx + 2]?.value !== ">";
          if (!isAssignDestructure) isObj = true;
        }
        delimStack.push({ ch: "{", isObjectLiteral: isObj });
      } else if (tok.value === "[" || tok.value === "(") {
        delimStack.push({ ch: tok.value, isObjectLiteral: false });
      } else if (tok.value === "}" || tok.value === "]" || tok.value === ")") {
        if (delimStack.length > 0) delimStack.pop();
      } else if (inLoop[i] === 1 && tok.value === "." && next?.value === "." && next2?.value === ".") {
        const top = delimStack.length > 0 ? delimStack[delimStack.length - 1] : undefined;
        if (top !== undefined && top.ch === "{" && top.isObjectLiteral) {
          report(
            "no-hot-loop-deopt",
            tok.line,
            "Object spread `{ ...obj }` inside a loop triggers Bun AOT `#changed-shape` slow writes; construct a fixed-shape object literal instead",
          );
        }
      }
      continue;
    }

    if (inLoop[i] !== 1 || tok.kind !== "ident") continue;
    const isMemberProp = prev?.kind === "punct" && prev.value === ".";

    if (isMemberProp && tok.value === "at" && next?.value === "(") {
      report(
        "no-hot-loop-deopt",
        tok.line,
        "`.at()` inside a loop defeats Bun AOT type narrowing (`#call-result`); use indexed access `arr[arr.length - 1]` or `arr[i]`",
      );
    } else if (!isMemberProp && tok.value === "try" && next?.value === "{") {
      report(
        "no-hot-loop-deopt",
        tok.line,
        "`try/catch` inside a loop blocks Bun AOT escape analysis and adds per-iteration overhead; move `try/catch` outside the loop or validate inputs",
      );
    } else if (tok.value === "new" && next?.kind === "ident" && next.value === "RegExp" && next2?.value === "(") {
      report(
        "no-hot-loop-deopt",
        tok.line,
        "`new RegExp()` inside a loop recompiles the regex every iteration; hoist it to module scope or use a regex literal",
      );
    } else if (isMemberProp && tok.value === "placeOf" && next?.value === "(") {
      report(
        "no-hot-loop-deopt",
        tok.line,
        "`placeOf()` rescans the element tree from root (`O(N^2)` inside loops); walk with a `path` stack and call `placeOfPath(path)`",
      );
    }
  }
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
export function inspectRules(directory: string, design?: Design): RuleViolation[] {
  const files = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => /\.tsx?$/.test(file) && file !== "api.ts" && !file.includes("node_modules"))
    .sort()
    .map((file) => ({ file, source: readFileSync(join(directory, file), "utf8") }));
  const app = files.filter(({ file }) => !/\.test\.tsx?$/.test(file)).map(({ file, source }) => ({ file, source, tokens: tokenizeTs(source) }));

  const violations = files.flatMap(({ file, source }) => checkSourceRules(file, source, { design }));
  for (const violation of violations) {
    const { component } = violation;
    if (!component) continue;
    const used = app.flatMap(({ file, tokens }) => usesOf(component, tokens).map((use) => ({ ...use, file })));
    violation.uses = used.map(({ file, line }) => `${file}:${line}`);
    const { length } = violation.uses;
    if (length > 0) violation.correction = `\`${component}\` is only empty space, and ${length} ${length === 1 ? "place uses" : "places use"} it: ${placesOf(violation.uses)}. Remove it there too. ${violation.correction}${sizeAdvice(used.flatMap(({ sizes }) => sizes), design)}`;
  }

  const colors = new Map<number, { file: string; line: number; source: string }[]>();
  for (const { file, source, tokens } of app) {
    for (const { rgb, line } of rawColors(tokens)) colors.set(rgb, [...(colors.get(rgb) ?? []), { file, line, source }]);
  }
  for (const [rgb, places] of colors) {
    if (places.length <= MAX_REPEATED_COLOR) continue;
    const [{ file, line, source }] = places as [(typeof places)[number]];
    const uses = places.map((place) => `${place.file}:${place.line}`);
    violations.push({
      rule: "repeated-color",
      file,
      line,
      snippet: source.split("\n")[line - 1]!.trim(),
      correction: `0x${rgb.toString(16).padStart(6, "0")} is written ${places.length} times: ${placesOf(uses)}. ${colorAdvice(rgb, design)}`,
      ...RULE_REMEDIATION["repeated-color"],
      uses,
    });
  }
  return violations;
}

function placesOf(uses: string[]): string {
  const shown = uses.slice(0, MAX_PLACES).join(", ");
  return uses.length > MAX_PLACES ? `${shown} and ${uses.length - MAX_PLACES} more` : shown;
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
export function brokenRules(directory: string, design?: Design): string[] {
  return formatRuleViolations(inspectRules(directory, design));
}
