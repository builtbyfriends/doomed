// Writes src/tags.generated.ts: the Doomed elements and helpers that each card imports, also through the components that it uses.
import { dirname, join, relative } from "node:path";

const src = join(import.meta.dir, "../src");
/** Nearly every card has these, so they don't say anything about it. */
const EVERYWHERE = new Set("feature text number flag choice list record optional map Stack Text Surface Icon Divider Grid Column iconDrawing".split(" "));
const seen = new Map<string, Promise<Set<string>>>();

/** What these files import doesn't count, except that their buttons are a `Press`. */
const SHARED = /components\/parts$|\/icons$|\/dates$/;

function usedBy(path: string): Promise<Set<string>> {
  let names = seen.get(path);
  if (!names) seen.set(path, (names = read(path)));
  return names;
}
async function read(path: string): Promise<Set<string>> {
  const source = await Bun.file(path).text();
  const names = new Set<string>();
  for (const [, inside, from] of source.matchAll(/import \{([^}]+)\} from "([^"]+)"/g)) {
    if (from === "doomed") {
      for (const name of inside!.split(",").map((part) => part.trim().replace(/ as .*/, ""))) if (name && !name.startsWith("type ") && !EVERYWHERE.has(name)) names.add(name);
    } else if (/components\/parts$/.test(from!)) {
      if (/\b(Action|Tool)\b/.test(inside!)) names.add("Press");
    } else if (from!.startsWith(".") && !SHARED.test(from!)) {
      const next = join(dirname(path), from!);
      const file = (await Bun.file(`${next}.tsx`).exists()) ? `${next}.tsx` : `${next}.ts`;
      for (const name of await usedBy(file)) names.add(name);
    }
  }
  return names;
}

const tags: Record<string, string[]> = {};
for await (const file of new Bun.Glob("cards/*/index.ts").scan(src)) {
  const source = await Bun.file(join(src, file)).text();
  const files = new Map([...source.matchAll(/import \{ (\w+) \} from "\.\/([^"]+)"/g)].map(([, name, path]) => [name!, join(src, dirname(file), `${path}.tsx`)]));
  for (const [, id, demo] of source.matchAll(/id: "([^"]+)".*?Demo: (\w+)/g)) tags[id!] = [...(await usedBy(files.get(demo!)!))].sort();
}
const lines = Object.keys(tags).sort().map((id) => `  "${id}": ${JSON.stringify(tags[id])},`);
const out = join(src, "tags.generated.ts");
await Bun.write(out, `// Written by \`bun scripts/tags.ts\`. Don't edit it.\nexport const TAGS: Record<string, readonly string[]> = {\n${lines.join("\n")}\n};\n`);
console.log(`${lines.length} cards in ${relative(process.cwd(), out)}`);
