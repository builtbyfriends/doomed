import { rename } from "node:fs/promises";
import { DRIVE } from "../src/messages";
import { compile } from "./compile";
import { outputPath, type Project } from "./project";
import { addLatest, latestVersions, readLatest } from "./releases";
import { recordState } from "./saved-shape";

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

async function buildExecutable(project: Project): Promise<string> {
  const outfile = outputPath(project, process.platform === "win32" ? `${project.config.name}.exe` : project.config.name);
  await rename(await compileCurrent(project), outfile);
  return outfile;
}

/** Builds the app as one executable. */
export async function build(project: Project): Promise<void> {
  await buildExecutable(project);
  await recordState(project);
}

/** Builds the app and opens it, so that agents can use it too. Nobody else gets it, so its state can still change in any way. */
export async function start(project: Project): Promise<void> {
  const executable = await buildExecutable(project);
  await Bun.spawn([executable], { cwd: project.directory, env: { ...process.env, [DRIVE]: "1" }, stdio: ["inherit", "inherit", "inherit"] }).exited;
}
