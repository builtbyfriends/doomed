import { mkdir, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/** Bundles a version of the app into one file that running apps can load, on any platform. */
export async function publishUpdate(entry: string, outfile: string): Promise<void> {
  const { outputs } = await Bun.build({ entrypoints: [resolve(entry)], target: "bun" });
  await mkdir(dirname(outfile), { recursive: true });
  // Renaming is atomic, so a running app never reads half an update.
  const partial = `${outfile}.partial`;
  await Bun.write(partial, outputs[0]!);
  await rename(partial, outfile);
}

if (import.meta.main) {
  const [entry = "src/app.ts", outfile = "dist/update.js"] = Bun.argv.slice(2);
  await publishUpdate(entry, outfile);
  console.log(`Published ${entry} to ${outfile}`);
}
