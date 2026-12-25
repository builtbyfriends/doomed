// What an agent reads about an app: its parts, its state, synced collections, semantic markdown map, and what happened.
import { short, type Engine, type Outcome } from "./engine";
import { isPackedBatch, type App, type Drawing, type Element, type Feature } from "./feature";
import { describeShape } from "@doomed/protocol/fields";
import { isPrivate, optionsOf, textOf } from "./screen";

/** One action can change thousands of values. Then a few are enough to see what it did. */
const MAX_CHANGES = 12;
const SOME_CHANGES = 3;

export const outline = (app: App<any>): string => {
  const sections: string[] = [];
  if (app.sync) {
    const syncLines = ["sync"];
    for (const [key, col] of Object.entries<any>(app.sync.collections)) {
      const idx = Object.keys(col.indexes);
      syncLines.push(`  collection ${key}: { ${describeShape(col.fields)} }${idx.length ? ` [indexes: ${idx.join(", ")}]` : ""}`);
    }
    for (const [name, mut] of Object.entries<any>(app.sync.mutators)) {
      syncLines.push(`  mutator    ${name}(${describeShape(mut.input)})`);
    }
    if (app.sync.presence.cursors || Object.keys(app.sync.presence.state).length > 0) {
      syncLines.push(
        `  presence   ${[app.sync.presence.cursors && "cursors", describeShape(app.sync.presence.state)].filter(Boolean).join(", ")}`,
      );
    }
    sections.push(syncLines.join("\n"));
  }
  sections.push(...app.features.map(outlineOf));
  return sections.join("\n");
};

function outlineOf({ feature, definition }: Feature): string {
  const { uses, scoped, state, derived, actions, on, timers, checks, onRejected } = definition;
  const lines = (kind: string, items: object = {}, text: (name: string, item: any) => string = (name) => name) =>
    Object.entries(items).map(([name, item]) => `  ${kind.padEnd(8)}${text(name, item)}`);
  return [
    `${scoped ? "scoped " : ""}feature ${feature}${uses ? ` (uses ${Object.keys(uses).join(", ")})` : ""}`,
    `  state   ${describeShape(state) || "none"}`,
    ...lines("derived", derived),
    ...lines("action", actions, (name, { input }) => `${name}(${describeShape(input)})`),
    ...lines("on", on),
    ...lines("timer", timers),
    ...(onRejected ? ["  hook    onRejected"] : []),
    ...lines("check", checks),
  ].join("\n");
}

/** All values in short, or one of them in full, such as `inbox.selectedId` or `db.issues`. */
export function stateText(engine: Engine, path?: string): string {
  const featureByName = new Map(engine.app.features.map((f) => [f.feature, f]));
  const all: Record<string, any> = Object.fromEntries(
    engine.app.features
      .filter((f) => !f.definition.scoped)
      .map((feature) => [feature.feature, redactFeatureState(feature, engine.state[feature.feature] ?? {})]),
  );
  for (const inst of engine.scopedInstances()) {
    const feat = featureByName.get(inst.feature);
    if (feat) all[inst.id] = redactFeatureState(feat, inst.state);
  }
  if (engine.syncStore && engine.presenceStore) {
    const db = engine.db();
    const collections = Object.fromEntries(
      Object.keys(engine.syncSchema!.collections).map((key) => [key, db[key].all()]),
    );
    all.db = {
      ...collections,
      sync: db.sync,
      presence: db.presence,
    };
  }
  // Lists of numbers are on one line, because a drawing has thousands.
  if (path) return JSON.stringify(valueAt(all, path), null, 1).replace(/\[\n[\s\d.,-]+\]/g, (numbers) => numbers.replace(/\s+/g, " "));
  return Object.entries(all)
    .map(([feature, values]) => [feature, ...Object.entries(values).map(([name, value]) => `  ${name}: ${short(value, 100)}`)].join("\n"))
    .join("\n");
}

/** Arrays of records can also be searched by id, name or title, such as db.issues.lp14.status. */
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

const describe = ({ number, label, changes, ignored, error, failedChecks }: Outcome): string =>
  [
    `#${number} ${label}`,
    ...changes.slice(0, changes.length > MAX_CHANGES ? SOME_CHANGES : MAX_CHANGES).map((change) => `    ${change}`),
    ...(changes.length > MAX_CHANGES ? [`    and ${changes.length - SOME_CHANGES} more changes`] : []),
    ...(ignored ? [`    ignored: ${ignored}`] : []),
    ...(error ? [`    ERROR ${error}`] : []),
    ...failedChecks.map((check) => `    CHECK FAILED ${check}`),
  ].join("\n");

/** The part of `toMarkdown` that says what is on the screen. */
export const screenMarkdown = (elements: Element[]): string => `## Screen\n${markdownElements(elements, 0).join("\n") || "_empty_"}`;

/**
 * Semantic Markdown UI map combining rendered hierarchy, interactive control states,
 * live feature state, synced collections, peer presence, and available actions.
 */
export function toMarkdown(engine: Engine, elements: Element[] = engine.render(() => {})): string {
  const sections: string[] = [`# ${engine.app.title}`];

  sections.push(screenMarkdown(elements));

  const featureByName = new Map(engine.app.features.map((f) => [f.feature, f]));
  const stateLines: string[] = [];
  for (const feature of engine.app.features) {
    if (feature.definition.scoped) continue;
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(redactFeatureState(feature, engine.state[feature.feature] ?? {}))) pairs.push(`\`${k}=${short(v, 80)}\``);
    if (pairs.length > 0) stateLines.push(`- **${feature.feature}**: ${pairs.join(", ")}`);
  }
  for (const inst of engine.scopedInstances()) {
    const feat = featureByName.get(inst.feature);
    if (!feat) continue;
    const pairs: string[] = [];
    for (const [k, v] of Object.entries(redactFeatureState(feat, inst.state))) pairs.push(`\`${k}=${short(v, 80)}\``);
    if (pairs.length > 0) stateLines.push(`- **${inst.id}**: ${pairs.join(", ")}`);
  }
  if (engine.syncStore && engine.presenceStore) {
    const db = engine.db();
    const s = db.sync;
    const syncPairs = [
      `\`status=${s.status}\``,
      `\`pending=${s.pendingCount}\``,
      ...(s.rejections.length > 0 ? [`\`rejections=${s.rejections.length}\``] : []),
      ...(db.presence.peers.length > 0 ? [`\`peers=${db.presence.peers.length}\``] : []),
    ];
    for (const key of Object.keys(engine.syncSchema!.collections)) {
      syncPairs.push(`\`${key}=${db[key].count()}\``);
    }
    stateLines.push(`- **sync**: ${syncPairs.join(", ")}`);
  }
  if (stateLines.length > 0) sections.push(`## State\n${stateLines.join("\n")}`);

  const interactions = engine.interactions();
  if (interactions.length > 0) {
    const interLines = interactions.map(
      (w) => `- **${w.id}** (${w.name}): state=${short(w.state, 80)}, transitions=[${w.transitions.join(", ")}]`,
    );
    sections.push(`## Interactions\n${interLines.join("\n")}`);
  }

  const actionLines: string[] = [];
  for (const { feature, definition } of engine.app.features) {
    if (definition.scoped) continue;
    for (const [name, action] of Object.entries<any>(definition.actions ?? {})) {
      const sig = describeShape(action.input);
      actionLines.push(`- \`${feature}.${name}(${sig})\``);
    }
  }
  for (const inst of engine.scopedInstances()) {
    const feat = featureByName.get(inst.feature);
    for (const [name, action] of Object.entries<any>(feat?.definition.actions ?? {})) {
      const sig = describeShape(action.input);
      actionLines.push(`- \`${inst.id}.${name}(${sig})\``);
    }
  }
  if (actionLines.length > 0) sections.push(`## Actions\n${actionLines.join("\n")}`);

  return sections.join("\n\n");
}

function shapeCountMd(shapes: readonly Drawing[]): number {
  let total = 0;
  for (const s of shapes) total += isPackedBatch(s) ? s.count : 1;
  return total;
}

/** One line, or a block of code for text that has more of them, because its line breaks and spaces count. */
function said(indent: string, before: string, text: string, after = ""): string[] {
  if (!text.trim().includes("\n")) return [`${indent}- ${before}${text}${after}`];
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)));
  const block = [fence, ...text.replace(/^\n+|\s+$/g, "").split("\n"), fence];
  const name = `${before.trim()}${after}`.trim();
  if (name) return [`${indent}- ${name}`, ...block.map((line) => (line ? `${indent}  ${line}` : ""))];
  return block.map((line, index) => (index === 0 ? `${indent}- ${line}` : line ? `${indent}  ${line}` : ""));
}

/** The texts inside, one for each that stands on its own. */
const textsIn = (elements: Element[] = []): string[] =>
  elements.flatMap((element) => (element.type === "Text" || element.type === "text" ? [textOf(element).trim()] : textsIn(element.props.children))).filter(Boolean);

const bare = (text: string) => text.replace(/\s+/g, "");

/** What is left to say of elements whose text is already said. */
const controlsIn = (elements: Element[] = []): Element[] =>
  elements.flatMap((element) => {
    const { type, props } = element;
    if (type === "text" || (type === "Text" && !props.role && !props.a11y)) return [];
    return !props.label && (type === "Stack" || type === "Surface") ? controlsIn(props.children) : [element];
  });

function markdownElements(elements: Element[], depth: number): string[] {
  const indent = "  ".repeat(depth);
  const out: string[] = [];
  for (const element of elements) {
    const { type, props } = element;
    const flags: string[] = [];
    if (props.disabled) flags.push("disabled");
    if (props.selected) flags.push("selected");
    const a11y = props.a11y;
    if (a11y?.role) flags.push(`role=${a11y.role}`);
    if (a11y?.expanded !== undefined) flags.push(`expanded=${a11y.expanded}`);
    if (a11y?.checked !== undefined) flags.push(`checked=${a11y.checked}`);
    if (a11y?.valueNow !== undefined) flags.push(`value=${a11y.valueNow}`);
    const suffix = flags.length > 0 ? ` *(${flags.join(", ")})*` : "";
    switch (type) {
      case "Divider":
      case "Sound":
        break;
      case "Icon":
        if (props.label) out.push(`${indent}- Icon **${props.label}**${suffix}`);
        break;
      case "Image":
        out.push(`${indent}- Image **${props.label}** *(${props.width}×${props.height})*${suffix}`);
        break;
      case "Link":
        out.push(`${indent}- Link **${props.label}** (${props.href})${suffix}`);
        break;
      case "text":
        if (String(props.value).trim()) out.push(...said(indent, "", String(props.value)));
        break;
      case "Text": {
        const text = textOf(element);
        // A bullet that the app draws. Each line here has its own.
        if (!text.trim() || text.trim() === "•") break;
        const prefix = props.role === "heading" ? "Heading: " : props.role ? `[${props.role}] ` : "";
        out.push(...said(indent, prefix, text, suffix));
        break;
      }
      case "Press": {
        const body = textOf(element) === props.label ? [] : textsIn(props.children).filter((text) => text !== props.label);
        const extra = body.length > 0 ? ` — ${body.join(" · ")}` : "";
        out.push(`${indent}- Button **${props.label}**${extra}${suffix}`);
        break;
      }
      case "Input":
      case "TextArea": {
        const kindLabel = type === "TextArea" || props.multiline ? "TextArea" : "Input";
        const val = isPrivate(props)
          ? props.value
            ? "`[redacted]`"
            : "*empty*"
          : props.value
            ? `\`${JSON.stringify(props.value)}\``
            : "*empty*";
        out.push(`${indent}- ${kindLabel} **${props.label}**: ${val}${suffix}`);
        break;
      }
      case "Choice": {
        const opts = optionsOf(element);
        const current = opts.find((o) => o.value === props.value)?.label ?? props.value;
        out.push(`${indent}- Choice **${props.label}**: \`${current}\` *(options: ${opts.map((o) => o.label).join(", ")})*${suffix}`);
        break;
      }
      case "Canvas":
        // Without a label and shapes, it only makes room.
        if (!props.label && shapeCountMd(props.shapes) === 0) break;
        const size = ` *(${props.width}×${props.height}, ${shapeCountMd(props.shapes)} shapes)*${suffix}`;
        if (props.label?.includes("\n")) out.push(...said(indent, "Canvas", props.label, size));
        else out.push(`${indent}- Canvas **${props.label}**${size}`);
        break;
      default: {
        if (props.label && bare(textOf(element)) === bare(props.label)) {
          // A paragraph drawn word by word, for its bold words and links: its label is all of it.
          out.push(`${indent}- ${props.label}${suffix}`);
          out.push(...markdownElements(controlsIn(props.children), depth + 1));
          break;
        }
        const children = markdownElements(props.children ?? [], props.label ? depth + 1 : depth);
        if (props.label) {
          out.push(`${indent}- **${props.label}**${suffix}`);
          out.push(...children);
        } else {
          out.push(...children);
        }
      }
    }
  }
  return out;
}

function redactFeatureState(feature: Feature, state: Record<string, any>): Record<string, any> {
  const shape = feature.definition.state ?? {};
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(state)) {
    out[key] = shape[key]?.secure && value ? "[redacted]" : value;
  }
  return out;
}

/** One line for many ticks of the same timer, unless something came of them. */
export function describeAll(outcomes: Outcome[]): string {
  const groups: Outcome[][] = [];
  const isQuiet = ({ entry, error, failedChecks, syncEffect }: Outcome) =>
    entry.type === "timer" && !error && failedChecks.length === 0 && syncEffect.enqueued.length === 0;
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
