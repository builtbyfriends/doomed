// Strips `checks: { ... }` blocks from `feature(...)` definitions during production builds so
// invariant check functions and their description strings have zero binary size or runtime cost.
import { readFileSync, realpathSync } from "node:fs";
import type { BunPlugin } from "bun";

/** Replaces `checks: { ... }` properties inside `feature(...)` calls with `checks: undefined`. */
export function stripFeatureChecks(source: string): string {
  if (!source.includes("checks") || !source.includes("feature")) return source;
  const out: string[] = [];
  let last = 0;
  let i = 0;
  const n = source.length;

  const skipString = (quote: string) => {
    i++;
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (quote === "`" && ch === "$" && source[i + 1] === "{") {
        i += 2;
        skipBalanced("{", "}");
        continue;
      }
      i++;
      if (ch === quote) return;
    }
  };

  const skipComment = () => {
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

  const skipBalanced = (open: string, close: string) => {
    let depth = 1;
    while (i < n && depth > 0) {
      const ch = source[i]!;
      if (ch === "'" || ch === '"' || ch === "`") {
        skipString(ch);
        continue;
      }
      if (ch === "/" && skipComment()) continue;
      if (ch === open) depth++;
      else if (ch === close) depth--;
      i++;
    }
  };

  const isIdent = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

  while (i < n) {
    const ch = source[i]!;
    if (ch === "'" || ch === '"' || ch === "`") {
      skipString(ch);
      continue;
    }
    if (ch === "/" && skipComment()) continue;
    if (source.startsWith("checks", i) && !isIdent(source[i - 1]) && !isIdent(source[i + 6])) {
      let j = i + 6;
      while (j < n && /\s/.test(source[j]!)) j++;
      if (source[j] === ":") {
        j++;
        while (j < n && /\s/.test(source[j]!)) j++;
        if (source[j] === "{") {
          // Only strip object-property `checks: { ... }` (preceded by `,` or `{`).
          let k = i - 1;
          while (k >= 0 && /\s/.test(source[k]!)) k--;
          if (k >= 0 && (source[k] === "," || source[k] === "{")) {
            out.push(source.slice(last, j), "undefined");
            i = j + 1;
            skipBalanced("{", "}");
            last = i;
            continue;
          }
        }
      }
    }
    i++;
  }
  if (last === 0) return source;
  out.push(source.slice(last));
  return out.join("");
}

/** Bun build plugin that strips `checks` blocks from app source files under `rootDir`. */
export function stripChecksPlugin(rootDir: string): BunPlugin {
  let root = rootDir;
  try {
    root = realpathSync(rootDir);
  } catch {}
  return {
    name: "doomed-strip-checks",
    setup(build) {
      build.onLoad({ filter: /\.tsx?$/ }, (args) => {
        if ((!args.path.startsWith(root) && !args.path.startsWith(rootDir)) || args.path.includes("node_modules")) return;
        const source = readFileSync(args.path, "utf8");
        const stripped = stripFeatureChecks(source);
        if (stripped === source) return;
        return { contents: stripped, loader: args.path.endsWith(".tsx") ? "tsx" : "ts" };
      });
    },
  };
}
