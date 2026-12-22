import { createRelease, TARGET } from "../src/release";
import { readPrivateKey } from "./keys";
import { addLatestProgram, compileProgram, readLatestPrograms, removeLatestPrograms } from "./program";
import { updateServerOf, type Project } from "./project";

/** Compiles the app's current code and pushes what changed to every installed app. */
export async function publish(project: Project): Promise<void> {
  const privateKey = await readPrivateKey(project);
  const latest = await readLatestPrograms(project);
  if (latest.length === 0) throw new Error(`No app was built here yet for ${TARGET}. Build it before updating it.`);

  const next = await compileProgram(project);
  // Usually there is one. Building an installer adds another, until the next update brings them together.
  const releases = latest.map(({ version: from, program }) =>
    createRelease({ app: project.config.id, target: TARGET, from, version: next.version }, program, next.program, privateKey),
  );
  const response = await fetch(`${updateServerOf(project)}/releases`, { method: "POST", body: JSON.stringify(releases) });
  if (!response.ok) throw new Error(`The update server refused the update: ${await response.text()}`);

  await addLatestProgram(project, next);
  await removeLatestPrograms(project, latest);

  const { connected } = (await response.json()) as { connected: number };
  const size = Math.max(...releases.map(({ delta }) => delta.length));
  console.log(`Pushed ${(size / 1000).toFixed(1)} KB to ${connected} running app(s)`);
}
