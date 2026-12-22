// Finds changes to an app's state that would lose what people have saved.
import { resolve } from "node:path";
import type { App } from "../src/ui/feature";
import type { Field, Shape } from "../src/ui/fields";
import type { Project } from "./project";
import { addReleasedState, releasedStates } from "./releases";

/** The state of a version that people may have, as plain data. */
export type SavedShape = Record<string, Shape>;

export const savedShape = (app: App): SavedShape =>
  JSON.parse(JSON.stringify(Object.fromEntries(app.features.map(({ feature, definition }) => [feature, definition.state]))));

/** The app of a project. An entry module without features looks after its own state. */
export async function projectApp({ directory, config }: Project): Promise<App | undefined> {
  const entry = resolve(directory, config.entry);
  // Loading it would run it, outside its window.
  if (!new Bun.Transpiler({ loader: "tsx" }).scan(await Bun.file(entry).text()).exports.includes("default")) return undefined;
  const { default: app } = await import(entry);
  return app?.features && app;
}

/** Remembers the state of a version that people can get, so that later versions can't lose it unnoticed. */
export async function recordState(project: Project): Promise<void> {
  const app = await projectApp(project);
  if (app) await addReleasedState(project, savedShape(app));
}

/** Throws if anyone who gets the current code would lose state. */
export async function checkState(project: Project): Promise<void> {
  const app = await projectApp(project);
  if (!app) return;
  const lost = new Set((await releasedStates(project)).flatMap((state) => lostState(state, app)));
  if (lost.size > 0) throw new Error(`Nothing was published, because people would lose what they have saved:\n${[...lost].map((line) => `- ${line}`).join("\n")}`);
}

/** One line for each part of the old state that the app would lose, with how to keep it. */
export function lostState(old: SavedShape, { features, dropped = [] }: App): string[] {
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
    // What it converts is up to the app, and a wrong result stops the update.
    if (to.convert) return;
    const convert = `Write it as \`was("${name}", …, (old) => …)\` to convert it`;
    if (to.kind === "optional") return compare(from.kind === "optional" ? from.of : from, to.of, at, name);
    if (from.kind === "optional") return add(at, `${at} can be null in saved state. ${convert}`);
    if (from.kind !== to.kind) return add(at, `${at} was ${from.kind} and is now ${to.kind}. ${convert}`);
    if (to.kind === "choice") {
      const gone = from.options!.filter((option) => !to.options!.includes(option));
      if (gone.length > 0) add(at, `${at} can be ${gone.map((option) => JSON.stringify(option)).join(" or ")} in saved state. ${convert}`);
    }
    if (to.kind === "list") compare(from.of, to.of, `${at}[]`, name);
    if (to.kind === "map") compare(from.of, to.of, `${at}{}`, name);
    if (to.kind === "record") compareShapes(from.of, to.of, at);
  };

  for (const [name, shape] of Object.entries(old)) {
    const next = features.find(({ feature, definition }) => feature === name || namesOf(definition.was).includes(name));
    if (next) compareShapes(shape, next.definition.state, name);
    else add(name, `The feature ${name} is gone. If it has another name now, give that feature \`was: "${name}"\``);
  }
  return lost;
}

const namesOf = (was: string | string[] | undefined): string[] => [was ?? []].flat();
