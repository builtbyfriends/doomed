// What an agent reads about an app: its parts, its state and what happened. The text is short, because an agent pays for all of it.
import { requestText, short, type Engine, type Outcome } from "./engine";
import type { App, Feature } from "./feature";
import { describe as describeField, describeShape } from "./fields";

/** One action can change thousands of values. Then a few are enough to see what it did. */
const MAX_CHANGES = 12;
const SOME_CHANGES = 3;

export const outline = (app: App): string => app.features.map(outlineOf).join("\n");

function outlineOf({ feature, definition }: Feature): string {
  const { uses, state, actions, reads, writes, timers, checks } = definition;
  const lines = (kind: string, items: object = {}, text: (name: string, item: any) => string = (name) => name) =>
    Object.entries(items).map(([name, item]) => `  ${kind.padEnd(8)}${text(name, item)}`);
  return [
    `feature ${feature}${uses ? ` (uses ${Object.keys(uses).join(", ")})` : ""}`,
    `  state   ${describeShape(state) || "none"}`,
    ...lines("action", actions, (name, { input }) => `${name}(${describeShape(input)})`),
    ...lines("read", reads, (name, { value }) => `${name}: ${describeField(value)}`),
    ...lines("write", writes, (name, { input, queue, wait }) =>
      [`${name}(${describeShape(input)})`, queue && `in queue ${queue}`, wait && `waits ${wait} ms`].filter(Boolean).join(", "),
    ),
    ...lines("timer", timers),
    ...lines("check", checks),
  ].join("\n");
}

/** All values in short, or one of them in full, such as `shop.cart`. */
export function stateText(engine: Engine, path?: string): string {
  const all = Object.fromEntries(
    engine.app.features.map((feature) => {
      const isWrite = (name: string) => name in (feature.definition.writes ?? {});
      const reads = Object.entries(engine.data(feature)).map(([name, data]) => [name, isWrite(name) ? data : data.ready ? data.value : { status: data.status, error: data.error }]);
      return [feature.feature, { ...engine.state[feature.feature], ...Object.fromEntries(reads) }];
    }),
  );
  // Lists of numbers are on one line, because a drawing has thousands.
  if (path) return JSON.stringify(valueAt(all, path), null, 1).replace(/\[\n[\s\d.,-]+\]/g, (numbers) => numbers.replace(/\s+/g, " "));
  return Object.entries(all)
    .map(([feature, values]) => [feature, ...Object.entries(values).map(([name, value]) => `  ${name}: ${short(value, 100)}`)].join("\n"))
    .join("\n");
}

/** Arrays of records can also be searched by id, name or title, such as products.Mug.stock. */
export function step(value: any, key: string): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (key in value) return key;
  if (!Array.isArray(value)) return undefined;
  const index = value.findIndex((item) => item?.id === key || item?.name === key || item?.title === key);
  return index === -1 ? undefined : String(index);
}

export function valueAt(root: any, path: string): any {
  return path.split(".").reduce((value, key) => {
    const found = step(value, key);
    if (found === undefined) throw new Error(`There is no ${key} in ${path}`);
    return value[found];
  }, root);
}

const describe = ({ number, label, changes, ignored, started, error, failedChecks }: Outcome): string =>
  [
    `#${number} ${label}`,
    ...changes.slice(0, changes.length > MAX_CHANGES ? SOME_CHANGES : MAX_CHANGES).map((change) => `    ${change}`),
    ...(changes.length > MAX_CHANGES ? [`    and ${changes.length - SOME_CHANGES} more changes`] : []),
    ...(ignored ? [`    ignored: ${ignored}`] : []),
    ...started.map(({ name, request }) => `    sent ${name}: ${requestText(request)}`),
    ...(error ? [`    ERROR ${error}`] : []),
    ...failedChecks.map((check) => `    CHECK FAILED ${check}`),
  ].join("\n");

/** One line for many ticks of the same timer, unless something came of them. */
export function describeAll(outcomes: Outcome[]): string {
  const groups: Outcome[][] = [];
  const isQuiet = ({ entry, error, failedChecks, started }: Outcome) =>
    entry.type === "timer" && !error && failedChecks.length === 0 && started.length === 0;
  for (const outcome of outcomes) {
    const last = groups.at(-1);
    if (last && isQuiet(last[0]!) && isQuiet(outcome) && last[0]!.label === outcome.label) last.push(outcome);
    else groups.push([outcome]);
  }
  return groups
    .map((group) => {
      const [first, last] = [group[0]!, group.at(-1)!];
      if (group.length < 3) return group.map(describe).join("\n");
      return [`#${first.number} to #${last.number} ${first.label}, ${group.length} times`, ...last.changes.map((change) => `    last: ${change}`)].join("\n");
    })
    .join("\n");
}
