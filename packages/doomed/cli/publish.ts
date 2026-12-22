import { createRelease, TARGET } from "../src/release";
import { compile } from "./compile";
import { readPrivateKey } from "./keys";
import { updateServerOf, type Project } from "./project";
import { addLatest, latestVersions, readLatest, removeLatest } from "./releases";
import { checkState, recordState } from "./saved-shape";

/** Compiles the app's current code and pushes what changed to every installed app. */
export async function publish(project: Project): Promise<void> {
  const privateKey = await readPrivateKey(project);
  const latest = await latestVersions(project);
  if (latest.length === 0) throw new Error(`No app was built here yet for ${TARGET}. Build it before updating it.`);

  await checkState(project);
  const version = Date.now();
  const file = await compile(project, version);
  const executable = await Bun.file(file).bytes();

  // Usually there is one. Building an installer adds another, until the next update brings them together.
  const releases = [];
  for (const from of latest) {
    const previous = await readLatest(project, from);
    releases.push(createRelease({ app: project.config.id, target: TARGET, from, version }, previous.executable, executable, privateKey));
  }
  const response = await fetch(`${updateServerOf(project)}/releases`, { method: "POST", body: JSON.stringify(releases) });
  if (!response.ok) throw new Error(`The update server refused the update: ${await response.text()}`);

  await addLatest(project, { version, executable });
  await removeLatest(project, latest);
  await recordState(project);

  const { connected } = (await response.json()) as { connected: number };
  const size = Math.max(...releases.map(({ delta }) => delta.length));
  console.log(`Pushed ${(size / 1000).toFixed(1)} KB to ${connected} running app(s)`);
}
