// Finds changes to an app's feature state, synced collections, or mutator inputs that would lose what people have saved.
import { resolve } from "node:path";
import type { App } from "@doomed/ui/feature";
import type { Field, Shape } from "@doomed/protocol/fields";
import type { Project } from "./project";
import { addReleasedState, releasedStates } from "./releases";

/**
 * The state & sync schema of a released version, as plain data.
 * Supports both legacy feature-map format (`{ featureName: Shape }`) and structured `{ features, collections, mutators }`.
 */
export type SavedShape =
  | Record<string, Shape>
  | {
      __doomedShape: 2;
      features: Record<string, Shape>;
      collections?: Record<string, Shape>;
      mutators?: Record<string, Shape>;
    };

const resolveSync = (app: App<any>) => app.sync ?? app.features.find((f) => f.definition.sync)?.definition.sync;

export const savedShape = (app: App<any>): SavedShape => {
  const features = Object.fromEntries(app.features.map(({ feature, definition }) => [feature, definition.state]));
  const sync = resolveSync(app);
  if (!sync) return JSON.parse(JSON.stringify(features));
  const collections = Object.fromEntries(Object.entries<any>(sync.collections).map(([key, col]) => [key, col.fields]));
  const mutators = Object.fromEntries(Object.entries<any>(sync.mutators).map(([name, mut]) => [name, mut.input ?? {}]));
  return JSON.parse(JSON.stringify({ __doomedShape: 2, features, collections, mutators }));
};

/** The app of a project. An entry module without features looks after its own state. */
export async function projectApp({ directory, config }: Project): Promise<App<any> | undefined> {
  const entry = resolve(directory, config.entry);
  if (!new Bun.Transpiler({ loader: "tsx" }).scan(await Bun.file(entry).text()).exports.includes("default")) return undefined;
  const { default: app } = await import(entry);
  return app?.features && app;
}

/** Remembers the state & sync schema of a released version so later versions can't lose data unnoticed. */
export async function recordState(project: Project): Promise<void> {
  const app = await projectApp(project);
  if (app) await addReleasedState(project, savedShape(app));
}

/** Throws if anyone who gets the current code would lose saved state or break pending offline mutations. */
export async function checkState(project: Project): Promise<void> {
  const app = await projectApp(project);
  if (!app) return;
  const lost = new Set((await releasedStates(project)).flatMap((state) => lostState(state, app)));
  if (lost.size > 0) throw new Error(`Nothing was published, because people would lose what they have saved:\n${[...lost].map((line) => `- ${line}`).join("\n")}`);
}

/** One line for each part of old state, synced collections, or mutator inputs that the app would lose. */
export function lostState(old: SavedShape, app: App<any>): string[] {
  const { features, dropped = [] } = app;
  const sync = resolveSync(app);
  const lost: string[] = [];
  const add = (path: string, problem: string) => {
    if (!dropped.includes(path)) lost.push(`${problem}, or add "${path}" to \`dropped\` in the app if nobody needs it`);
  };

  const compareShapes = (from: Shape, to: Shape, path: string) => {
    for (const [name, field] of Object.entries(from)) {
      const at = `${path}.${name}`;
      const next = Object.entries(to).find(([now, { was }]) => now === name || was?.includes(name))?.[1];
      if (next) compare(field, next, at, name);
      else add(at, `${at} is gone. If it has another name now, write the new field as \`was("${name}", …)\``);
    }
  };
  const compare = (from: Field<any>, to: Field<any>, at: string, name: string) => {
    if (to.convert) return;
    const convert = `Write it as \`was("${name}", …, (old) => …)\` to convert it`;
    if (to.kind === "optional") return compare(from.kind === "optional" ? from.of : from, to.of, at, name);
    if (from.kind === "optional") return add(at, `${at} can be null in saved state. ${convert}`);
    if (from.kind === "text" && to.kind === "richtext") return;
    if (from.kind !== to.kind) return add(at, `${at} was ${from.kind} and is now ${to.kind}. ${convert}`);
    if (to.kind === "choice") {
      const gone = from.options!.filter((option) => !to.options!.includes(option));
      if (gone.length > 0) add(at, `${at} can be ${gone.map((option) => JSON.stringify(option)).join(" or ")} in saved state. ${convert}`);
    }
    if (to.kind === "list") compare(from.of, to.of, `${at}[]`, name);
    if (to.kind === "map") compare(from.of, to.of, `${at}{}`, name);
    if (to.kind === "record") compareShapes(from.of, to.of, at);
  };

  const oldFeatures: Record<string, Shape> = "__doomedShape" in old ? (old as any).features : (old as Record<string, Shape>);
  for (const [name, shape] of Object.entries(oldFeatures)) {
    const next = features.find(({ feature, definition }) => feature === name || namesOf(definition.was).includes(name));
    if (next) compareShapes(shape, next.definition.state, name);
    else add(name, `The feature ${name} is gone. If it has another name now, give that feature \`was: "${name}"\``);
  }

  if ("__doomedShape" in old && (old as any).collections) {
    const oldCols: Record<string, Shape> = (old as any).collections;
    const nextCols = sync?.collections ?? {};
    for (const [name, shape] of Object.entries(oldCols)) {
      const next = Object.entries<any>(nextCols).find(([key, col]) => key === name || col.collection === name || col.was?.includes(name))?.[1];
      if (next) compareShapes(shape, next.fields, `sync.${name}`);
      else add(`sync.${name}`, `The synced collection "${name}" is gone. Give the replacement \`was: "${name}"\``);
    }
  }

  if ("__doomedShape" in old && (old as any).mutators) {
    const oldMuts: Record<string, Shape> = (old as any).mutators;
    const nextMuts = sync?.mutators ?? {};
    for (const [name, shape] of Object.entries(oldMuts)) {
      const next = nextMuts[name];
      if (!next) {
        add(`mutator.${name}`, `The mutator "${name}" is gone, which could strand pending offline outbox mutations`);
        continue;
      }
      const nextInput: Shape = next.input ?? {};
      compareShapes(shape, nextInput, `mutator.${name}`);
      for (const [fieldName, field] of Object.entries(nextInput)) {
        if (field.kind === "optional" || field.convert) continue;
        const existed = fieldName in shape || (field.was?.some((w) => w in shape) ?? false);
        if (!existed) {
          add(
            `mutator.${name}.${fieldName}`,
            `mutator.${name}.${fieldName} is a new required input field that could strand pending offline mutations. Make it optional(...)`,
          );
        }
      }
    }
  }

  return lost;
}

const namesOf = (was: string | string[] | undefined): string[] => [was ?? []].flat();
