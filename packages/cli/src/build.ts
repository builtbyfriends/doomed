import { rename } from "node:fs/promises";
import { DRIVE } from "@doomed/window/messages";
import { compile } from "./compile";
import { fileNameOf, outputPath, type Project } from "./project";
import { addLatest, latestVersions, readLatest } from "./releases";
import { recordState } from "./saved-shape";

/** Compiles the app. If nothing changed since the last version that is out, this is that version again. */
async function compileCurrent(project: Project, stripChecks = true): Promise<string> {
  const last = (await latestVersions(project)).at(-1);
  if (stripChecks && last !== undefined) {
    const file = await compile(project, last, { stripChecks });
    const { executable } = await readLatest(project, last);
    if (Buffer.from(executable).equals(await Bun.file(file).bytes())) return file;
  }
  const version = Date.now();
  const file = await compile(project, version, { stripChecks });
  if (stripChecks) await addLatest(project, { version, executable: await Bun.file(file).bytes() });
  return file;
}

/** Without `stripChecks`, agents can use the app. */
export async function buildExecutable(project: Project, stripChecks = true): Promise<string> {
  const name = fileNameOf(project.config);
  const outfile = outputPath(project, process.platform === "win32" ? `${name}.exe` : name);
  await rename(await compileCurrent(project, stripChecks), outfile);
  return outfile;
}

/** Builds the app as one executable with production invariant checks stripped. */
export async function build(project: Project): Promise<void> {
  await buildExecutable(project, true);
  await recordState(project);
}

/** Builds the app with checks enabled and opens it so agents and developers can drive and verify it live. */
export async function start(project: Project): Promise<void> {
  const executable = await buildExecutable(project, false);
  await Bun.spawn([executable], { cwd: project.directory, env: { ...process.env, [DRIVE]: "1" }, stdio: ["inherit", "inherit", "inherit"] }).exited;
}
