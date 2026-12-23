// Strips `checks: { ... }` blocks from `feature(...)` definitions during production builds so
// invariant check functions and their description strings have zero binary size or runtime cost.
import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import type { BunPlugin } from "bun";

const REGEX_PREV_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "else",
  "do",
  "extends",
]);

const REGEX_PREV_PUNCT = new Set(["(", "[", "{", ",", ";", ":", "?", "!", "=", "=>", "&", "|", "^", "~", "+", "-", "*", "%", "<", ">"]);

interface Token {
  kind: "ident" | "punct" | "string" | "regex" | "other";
  value: string;
  start: number;
  end: number;
}

const isIdentStart = (ch: string | undefined) => ch !== undefined && /[A-Za-z_$]/.test(ch);
const isIdentPart = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

/**
 * Lightweight TS/TSX scanner that properly handles comments, strings, template literals,
 * regex literals, and JSX text (so apostrophes like `<Text>Don't</Text>` never corrupt scanning).
 */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const n = source.length;
  let i = 0;

  const lastToken = (): Token | undefined => tokens[tokens.length - 1];
  const canStartExpr = (): boolean => {
    const prev = lastToken();
    if (!prev) return true;
    if (prev.kind === "ident") return REGEX_PREV_KEYWORDS.has(prev.value);
    if (prev.kind === "punct") return REGEX_PREV_PUNCT.has(prev.value);
    return false;
  };

  const skipComment = (): boolean => {
    if (source[i] === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      return true;
    }
    if (source[i] === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
      return true;
    }
    return false;
  };

  const skipString = (quote: string): void => {
    const start = i++;
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (quote === "`" && ch === "$" && source[i + 1] === "{") {
        i += 2;
        scanUntilBraceClose();
        continue;
      }
      i++;
      if (ch === quote) break;
    }
    tokens.push({ kind: "string", value: quote, start, end: i });
  };

  const skipRegex = (): void => {
    const start = i++;
    let inClass = false;
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "[") inClass = true;
      else if (ch === "]") inClass = false;
      else if (ch === "/" && !inClass) {
        i++;
        while (i < n && /[a-z]/i.test(source[i]!)) i++;
        break;
      } else if (ch === "\n") {
        break;
      }
      i++;
    }
    tokens.push({ kind: "regex", value: "/", start, end: i });
  };

  /** Scans a JSX element/fragment starting at `<`, emitting tokens only for embedded `{ ... }` JS expressions. */
  const skipJsx = (): void => {
    const start = i;
    let depth = 0;

    const readTagHeader = (): "self-closing" | "closing" | "opening" => {
      i++; // consume '<'
      const isClosing = source[i] === "/";
      if (isClosing) i++;
      // Fragment <> or </>
      if (source[i] === ">") {
        i++;
        return isClosing ? "closing" : "opening";
      }
      // Tag name (e.g. Stack, Foo.Bar)
      while (i < n && /[A-Za-z0-9_$.:-]/.test(source[i]!)) i++;
      while (i < n) {
        const ch = source[i]!;
        if (ch === "/" && source[i + 1] === ">") {
          i += 2;
          return "self-closing";
        }
        if (ch === ">") {
          i++;
          return isClosing ? "closing" : "opening";
        }
        if (ch === "'" || ch === '"') {
          const q = source[i++]!;
          while (i < n && source[i] !== q) {
            if (source[i] === "\\") i += 2;
            else i++;
          }
          if (i < n) i++;
          continue;
        }
        if (ch === "{") {
          tokens.push({ kind: "punct", value: "{", start: i, end: i + 1 });
          i++;
          scanUntilBraceClose();
          continue;
        }
        if (ch === "/" && skipComment()) continue;
        i++;
      }
      return isClosing ? "closing" : "opening";
    };

    const firstKind = readTagHeader();
    if (firstKind === "self-closing") {
      tokens.push({ kind: "other", value: "jsx", start, end: i });
      return;
    }
    if (firstKind === "opening") depth = 1;

    while (i < n && depth > 0) {
      const ch = source[i]!;
      if (ch === "{") {
        tokens.push({ kind: "punct", value: "{", start: i, end: i + 1 });
        i++;
        scanUntilBraceClose();
        continue;
      }
      if (ch === "<") {
        const next = source[i + 1];
        if (next === "/" || next === ">" || isIdentStart(next)) {
          const kind = readTagHeader();
          if (kind === "opening") depth++;
          else if (kind === "closing") depth--;
          continue;
        }
      }
      i++;
    }
    tokens.push({ kind: "other", value: "jsx", start, end: i });
  };

  const looksLikeJsx = (): boolean => {
    if (!canStartExpr()) return false;
    const next = source[i + 1];
    if (next === ">") return true; // fragment <>
    if (!isIdentStart(next)) return false;
    // Distinguish JSX `<Tag ...>` from TS generic `<T>(...)` / `<T extends ...>` by scanning past tag name.
    let j = i + 1;
    while (j < n && /[A-Za-z0-9_$.:-]/.test(source[j]!)) j++;
    // If followed by `>` or `/>` or whitespace then attribute/closing, check for generic arrow/function patterns
    if (source[j] === "/" && source[j + 1] === ">") return true;
    if (source[j] === ">") {
      // `<T>(` or `<T>expr` type assertion vs JSX `<Text>hello</Text>` — check if next non-space is `(` (generic arrow)
      let k = j + 1;
      while (k < n && /\s/.test(source[k]!)) k++;
      if (source[k] === "(") return false;
      return true;
    }
    if (/\s/.test(source[j] ?? "")) {
      let k = j;
      while (k < n && /\s/.test(source[k]!)) k++;
      if (source.startsWith("extends", k) && !isIdentPart(source[k + 7])) return false;
      if (isIdentStart(source[k]) || source[k] === "{" || source[k] === "/" || source[k] === ">") return true;
    }
    return false;
  };

  const scanOne = (): boolean => {
    while (i < n) {
      const ch = source[i]!;
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "/" && skipComment()) continue;
      if (ch === "'" || ch === '"' || ch === "`") {
        skipString(ch);
        return true;
      }
      if (ch === "/" && canStartExpr()) {
        skipRegex();
        return true;
      }
      if (ch === "<" && looksLikeJsx()) {
        skipJsx();
        return true;
      }
      if (isIdentStart(ch)) {
        const start = i++;
        while (i < n && isIdentPart(source[i])) i++;
        tokens.push({ kind: "ident", value: source.slice(start, i), start, end: i });
        return true;
      }
      if (ch === "=" && source[i + 1] === ">") {
        tokens.push({ kind: "punct", value: "=>", start: i, end: i + 2 });
        i += 2;
        return true;
      }
      tokens.push({ kind: "punct", value: ch, start: i, end: i + 1 });
      i++;
      return true;
    }
    return false;
  };

  const scanUntilBraceClose = (): void => {
    let depth = 1;
    while (i < n && depth > 0) {
      if (!scanOne()) break;
      const tok = tokens[tokens.length - 1]!;
      if (tok.kind === "punct" && tok.value === "{") depth++;
      else if (tok.kind === "punct" && tok.value === "}") depth--;
    }
  };

  while (scanOne()) {}
  return tokens;
}

/** Finds matching closing delimiter index (`)` or `}` or `]`) for token at `openIdx`. */
function findMatching(tokens: Token[], openIdx: number, open: string, close: string): number {
  let depth = 1;
  for (let idx = openIdx + 1; idx < tokens.length; idx++) {
    const t = tokens[idx]!;
    if (t.kind === "punct") {
      if (t.value === open) depth++;
      else if (t.value === close) {
        depth--;
        if (depth === 0) return idx;
      }
    }
  }
  return -1;
}

/** Finds top-level property values `{ ... }` inside an object literal whose `{` is at `objOpen`. */
function objectProperties(tokens: Token[], objOpen: number, objClose: number): { name: string; valueStart: number; valueEnd: number }[] {
  const props: { name: string; valueStart: number; valueEnd: number }[] = [];
  let idx = objOpen + 1;
  while (idx < objClose) {
    const tok = tokens[idx]!;
    let name: string | undefined;
    if (tok.kind === "ident") name = tok.value;
    else if (tok.kind === "string" && (tok.value === '"' || tok.value === "'")) {
      // Support quoted property names like `"checks": { ... }`
      name = undefined;
    }
    const colon = tokens[idx + 1];
    if (name && colon?.kind === "punct" && colon.value === ":") {
      const valueStart = idx + 2;
      let cursor = valueStart;
      let depth = 0;
      while (cursor < objClose) {
        const cur = tokens[cursor]!;
        if (cur.kind === "punct") {
          if (cur.value === "{" || cur.value === "(" || cur.value === "[") depth++;
          else if (cur.value === "}" || cur.value === ")" || cur.value === "]") depth--;
          else if (cur.value === "," && depth === 0) break;
        }
        cursor++;
      }
      props.push({ name, valueStart, valueEnd: cursor - 1 });
      idx = cursor + 1;
      continue;
    }
    // Skip balanced nested structures until next top-level comma
    let depth = 0;
    while (idx < objClose) {
      const cur = tokens[idx]!;
      if (cur.kind === "punct") {
        if (cur.value === "{" || cur.value === "(" || cur.value === "[") depth++;
        else if (cur.value === "}" || cur.value === ")" || cur.value === "]") depth--;
        else if (cur.value === "," && depth === 0) {
          idx++;
          break;
        }
      }
      idx++;
    }
  }
  return props;
}

/** Replaces `checks: { ... }` properties inside `feature(...)` definitions with `checks: undefined`. */
export function stripFeatureChecks(source: string): string {
  if (!source.includes("checks") || !source.includes("feature")) return source;
  const tokens = tokenize(source);
  const featureDefObjects = new Set<number>();

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx]!;

    // Pattern 1: `feature("name", { ... })` (excluding member calls like `obj.feature(...)`)
    if (tok.kind === "ident" && tok.value === "feature") {
      const prev = tokens[idx - 1];
      const next = tokens[idx + 1];
      if ((!prev || prev.kind !== "punct" || prev.value !== ".") && next?.kind === "punct" && next.value === "(") {
        const callClose = findMatching(tokens, idx + 1, "(", ")");
        if (callClose > idx + 1) {
          // Find the top-level comma separating arg 0 (name) from arg 1 (definition object)
          let depth = 0;
          for (let k = idx + 2; k < callClose; k++) {
            const t = tokens[k]!;
            if (t.kind === "punct") {
              if (t.value === "(" || t.value === "{" || t.value === "[") depth++;
              else if (t.value === ")" || t.value === "}" || t.value === "]") depth--;
              else if (t.value === "," && depth === 0) {
                const defTok = tokens[k + 1];
                if (defTok?.kind === "punct" && defTok.value === "{") {
                  featureDefObjects.add(k + 1);
                }
                break;
              }
            }
          }
        }
      }
    }

    // Pattern 2: Pre-built feature object `{ feature: "demo", definition: { ..., checks: { ... } } }`
    if (tok.kind === "punct" && tok.value === "{") {
      const objClose = findMatching(tokens, idx, "{", "}");
      if (objClose > idx) {
        const props = objectProperties(tokens, idx, objClose);
        const hasFeatureStr = props.some((p) => p.name === "feature" && tokens[p.valueStart]?.kind === "string");
        const defProp = props.find((p) => p.name === "definition" && tokens[p.valueStart]?.kind === "punct" && tokens[p.valueStart]?.value === "{");
        if (hasFeatureStr && defProp) {
          featureDefObjects.add(defProp.valueStart);
        }
      }
    }
  }

  if (featureDefObjects.size === 0) return source;

  const replacements: { start: number; end: number }[] = [];
  for (const defOpen of featureDefObjects) {
    const defClose = findMatching(tokens, defOpen, "{", "}");
    if (defClose <= defOpen) continue;
    for (const prop of objectProperties(tokens, defOpen, defClose)) {
      if (prop.name !== "checks") continue;
      const openBrace = tokens[prop.valueStart];
      if (!openBrace || openBrace.kind !== "punct" || openBrace.value !== "{") continue;
      const closeBrace = findMatching(tokens, prop.valueStart, "{", "}");
      if (closeBrace <= prop.valueStart) continue;
      replacements.push({ start: openBrace.start, end: tokens[closeBrace]!.end });
    }
  }

  if (replacements.length === 0) return source;
  replacements.sort((a, b) => a.start - b.start);

  const out: string[] = [];
  let cursor = 0;
  for (const { start, end } of replacements) {
    if (start < cursor) continue;
    out.push(source.slice(cursor, start), "undefined");
    cursor = end;
  }
  out.push(source.slice(cursor));
  return out.join("");
}

function isInsideDir(dir: string, filePath: string): boolean {
  const prefix = dir.endsWith(sep) ? dir : `${dir}${sep}`;
  return filePath.startsWith(prefix);
}

/** Bun build plugin that strips `checks` blocks from app source files under `rootDir`. */
export function stripChecksPlugin(rootDir: string): BunPlugin {
  const resolvedRoot = resolve(rootDir);
  let realRoot = resolvedRoot;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {}
  return {
    name: "doomed-strip-checks",
    setup(build) {
      build.onLoad({ filter: /\.tsx?$/ }, (args) => {
        const resolvedPath = resolve(args.path);
        let realPath = resolvedPath;
        try {
          realPath = realpathSync(resolvedPath);
        } catch {}
        if ((!isInsideDir(realRoot, realPath) && !isInsideDir(resolvedRoot, resolvedPath)) || args.path.includes("node_modules")) return;
        const source = readFileSync(args.path, "utf8");
        const stripped = stripFeatureChecks(source);
        if (stripped === source) return;
        return { contents: stripped, loader: args.path.endsWith(".tsx") ? "tsx" : "ts" };
      });
    },
  };
}
