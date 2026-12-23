import { createDelta } from "../src/delta";
import { createRelease, TARGET } from "../src/release";
import { compile, windowContract } from "./compile";
import { infoPlist } from "./info-plist";
import { readPrivateKey } from "./keys";
import { updateServerOf, type Project } from "./project";
import { addLatest, latestVersions, readLatest, removeLatest } from "./releases";
import { checkState, recordState } from "./saved-shape";

/** Compiles the app's current code and pushes what changed to every installed app. */
export async function publish(project: Project): Promise<void> {
  const { config } = project;
  const privateKey = await readPrivateKey(project);
  await checkState(project);
  const latest = await latestVersions(project);
  const version = Date.now();
  const executable = await Bun.file(await compile(project, version)).bytes();
  const release = {
    app: config.id,
    target: TARGET,
    version,
    contract: await windowContract(),
    bundle: process.platform === "darwin" ? { name: config.name, infoPlist: infoPlist(config) } : undefined,
  };

  // Usually there is one. Building an installer adds another, until the next update brings them together.
  const deltas = [];
  for (const from of latest) {
    const previous = await readLatest(project, from);
    deltas.push(createRelease({ ...release, from }, executable, createDelta(previous.executable, executable), privateKey));
  }
  // For apps with a version that isn't here any more.
  const compressed = await addLatest(project, { version, executable });
  const whole = createRelease(release, executable, compressed, privateKey);
  const serverUrl = updateServerOf(project).replace(/\/+$/, "");
  const headers: Record<string, string> = {};
  if (process.env.DOOMED_PUBLISH_TOKEN) headers.authorization = `Bearer ${process.env.DOOMED_PUBLISH_TOKEN}`;
  const response = await fetch(`${serverUrl}/releases`, {
    method: "POST",
    headers,
    body: JSON.stringify([...deltas, whole]),
  }).catch((error) => error as Error);
  if (response instanceof Error || !response.ok) {
    await removeLatest(project, [version]);
    throw new Error(`The update server refused the update: ${response instanceof Error ? response.message : await response.text()}`);
  }
  await removeLatest(project, latest);
  await recordState(project);

  const { connected } = (await response.json()) as { connected: number };
  const size = Math.max(...(deltas.length > 0 ? deltas : [whole]).map(({ content }) => content.length));
  console.log(`Pushed ${(size / 1000).toFixed(1)} KB to ${connected} running app(s)`);
}
