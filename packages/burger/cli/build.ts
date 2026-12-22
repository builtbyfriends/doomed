import { rename } from "node:fs/promises";
import { compile } from "./compile";
import { outputPath, type Project } from "./project";
import { addLatest, latestVersions, readLatest } from "./releases";

/** Compiles the app. If nothing changed since the last version that is out, this is that version again. */
async function compileCurrent(project: Project): Promise<string> {
  const last = (await latestVersions(project)).at(-1);
  if (last !== undefined) {
    const file = await compile(project, last);
    const { executable } = await readLatest(project, last);
    if (Buffer.from(executable).equals(await Bun.file(file).bytes())) return file;
  }
  const version = Date.now();
  const file = await compile(project, version);
  await addLatest(project, { version, executable: await Bun.file(file).bytes() });
  return file;
}

/** Builds the app as one executable and returns its path. */
export async function build(project: Project): Promise<string> {
  const outfile = outputPath(project, process.platform === "win32" ? `${project.config.name}.exe` : project.config.name);
  await rename(await compileCurrent(project), outfile);
  return outfile;
}

/** Builds the app and opens it. */
export async function start(project: Project): Promise<void> {
  const executable = await build(project);
  await Bun.spawn([executable], { cwd: project.directory, stdio: ["inherit", "inherit", "inherit"] }).exited;
}
