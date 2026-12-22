import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { TARGET } from "../src/release";
import type { Project } from "./project";
import type { SavedShape } from "./saved-shape";

const EXTENSION = ".zst";

/** The executable of one version of the app, exactly as it is on the computers that have it. */
export interface CompiledVersion {
  version: number;
  executable: Uint8Array;
}

const releasesDirectory = ({ directory }: Project) => join(directory, "releases", TARGET);

/**
 * The versions that installed apps can have and that no update was made for yet. An update is
 * the difference from one of these, so without them installed apps can't be updated.
 */
export async function latestVersions(project: Project): Promise<number[]> {
  const names = await readdir(releasesDirectory(project)).catch(() => []);
  return names.filter((name) => name.endsWith(EXTENSION)).map((name) => parseInt(name)).sort((a, b) => a - b);
}

const releaseFile = (project: Project, version: number) => join(releasesDirectory(project), `${version}${EXTENSION}`);

export async function readLatest(project: Project, version: number): Promise<CompiledVersion> {
  return { version, executable: await Bun.zstdDecompress(await Bun.file(releaseFile(project, version)).bytes()) };
}

export async function addLatest(project: Project, { version, executable }: CompiledVersion): Promise<void> {
  await mkdir(releasesDirectory(project), { recursive: true });
  await Bun.write(releaseFile(project, version), await Bun.zstdCompress(executable));
}

export async function removeLatest(project: Project, versions: number[]): Promise<void> {
  for (const version of versions) await rm(releaseFile(project, version));
}

const statesFile = ({ directory }: Project) => join(directory, "releases", "state.json");

/** What the state looked like in every version that people can have, from old to new. */
export async function releasedStates(project: Project): Promise<SavedShape[]> {
  const file = Bun.file(statesFile(project));
  return (await file.exists()) ? await file.json() : [];
}

export async function addReleasedState(project: Project, state: SavedShape): Promise<void> {
  const states = await releasedStates(project);
  if (states.some((released) => Bun.deepEquals(released, state))) return;
  await Bun.write(statesFile(project), JSON.stringify([...states, state], null, 2));
}
