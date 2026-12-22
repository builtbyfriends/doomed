// What app code can't do, because Doomed then couldn't replay, test or update the app.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RULES: [pattern: RegExp, correction: string][] = [
  [/\bDate\.now\(|new Date\(\)|performance\.now\(/, "Use `now` from the third argument of the action"],
  [/\bMath\.random\(|randomUUID/, "Use `random()` from the third argument of the action"],
  [/\bfetch\(|XMLHttpRequest|WebSocket\(/, "Declare a read or a write"],
  [/\bset(Timeout|Interval)\(/, "Declare a timer"],
  [/\basync\b|\bawait\b/, "App code never waits. Declare a read or a write"],
  [/from ["'](react|@tanstack)/, "Doomed doesn't use React. Put state in the feature"],
  [/\buse(State|Effect|Reducer|Memo|Ref)\(/, "Doomed has no hooks. Put state in the feature"],
];

/** An agent has to read a file to change it. */
const MAX_LINES = 300;

/** Returns each broken rule, with the file, the line and the correction. */
export function brokenRules(directory: string): string[] {
  const files = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => /\.tsx?$/.test(file) && file !== "api.ts" && !file.includes("node_modules"));
  return files.flatMap((file) => {
    const lines = readFileSync(join(directory, file), "utf8").trimEnd().split("\n");
    const broken = lines.flatMap((line, index) => {
      if (/^\s*(\/\/|\/?\*)/.test(line)) return [];
      return RULES.filter(([pattern]) => pattern.test(line)).map(([, correction]) => `${file}:${index + 1} ${line.trim()}\n    ${correction}`);
    });
    if (lines.length > MAX_LINES && !file.endsWith(".test.ts")) {
      broken.push(`${file} has ${lines.length} lines, and the limit is ${MAX_LINES}\n    Move part of its state to another feature, or part of its view to a component`);
    }
    return broken;
  });
}
