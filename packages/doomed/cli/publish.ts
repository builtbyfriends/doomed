import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createDelta } from "../src/delta";
import { formatRecordingJsonl, type CrashIncident } from "../src/incidents";
import { verifyCheckReceipt, type DoomedCheckReceipt } from "../src/receipt";
import { createRelease, TARGET } from "../src/release";
import { computeProjectTreeSha } from "./agent/feature-cache";
import { compile, windowContract } from "./compile";
import { infoPlist } from "./info-plist";
import { readPrivateKey, readPublicKey } from "./keys";
import { outputPath, updateServerOf, type Project } from "./project";
import { addLatest, latestVersions, readLatest, removeLatest } from "./releases";
import { checkState, recordState } from "./saved-shape";

export interface PublishOptions {
  channel?: string;
  receipt?: string;
  requireReceipt?: boolean;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (process.env.DOOMED_PUBLISH_TOKEN) headers.authorization = `Bearer ${process.env.DOOMED_PUBLISH_TOKEN}`;
  return headers;
}

/** Compiles the app's current code and pushes what changed to every installed app on the target channel. */
export async function publish(project: Project, options: PublishOptions = {}): Promise<void> {
  const { config } = project;
  await checkState(project);

  let receipt: DoomedCheckReceipt | undefined;
  const receiptFile = options.receipt ?? (options.requireReceipt ? outputPath(project, "check-receipt.json") : undefined);
  if (receiptFile) {
    const absReceipt = resolve(project.directory, receiptFile);
    if (!existsSync(absReceipt)) {
      throw new Error(`Check receipt not found at ${absReceipt}. Run \`doomed check --sign-receipt\` first.`);
    }
    receipt = (await Bun.file(absReceipt).json()) as DoomedCheckReceipt;
    const verified = verifyCheckReceipt(receipt, config.id, await readPublicKey(project));
    if (!verified.ok) throw new Error(`Check receipt rejected before publish: ${verified.reason}`);
    const { treeSha } = await computeProjectTreeSha(project.directory);
    if (receipt.treeSha !== treeSha) {
      throw new Error(`Check receipt is stale (receipt treeSha ${receipt.treeSha} != current ${treeSha}). Re-run \`doomed check --sign-receipt\`.`);
    }
  }
  const privateKey = await readPrivateKey(project);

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
  const channel = options.channel ?? config.updates?.channel;
  const query = channel ? `?channel=${encodeURIComponent(channel)}` : "";
  const releasesPayload = [...deltas, whole];
  const body = receipt ? JSON.stringify({ releases: releasesPayload, receipt }) : JSON.stringify(releasesPayload);

  const response = await fetch(`${serverUrl}/releases${query}`, {
    method: "POST",
    headers: { ...authHeaders(), "content-type": "application/json" },
    body,
  }).catch((error) => error as Error);
  if (response instanceof Error || !response.ok) {
    await removeLatest(project, [version]);
    throw new Error(`The update server refused the update: ${response instanceof Error ? response.message : await response.text()}`);
  }
  await removeLatest(project, latest);
  await recordState(project);

  const { connected, channel: publishedChannel } = (await response.json()) as { connected: number; channel?: string };
  const size = Math.max(...(deltas.length > 0 ? deltas : [whole]).map(({ content }) => content.length));
  const suffix = publishedChannel ? ` on channel ${publishedChannel}` : "";
  console.log(`Pushed ${(size / 1000).toFixed(1)} KB (v${version}${suffix}) to ${connected} running app(s)`);
}

export interface PromoteOptions {
  from?: string;
  to?: string;
  version?: number;
  force?: boolean;
  json?: boolean;
}

/** Promotes a verified release between channels (e.g. `canary` -> `lkgr` or `stable`). */
export async function promote(project: Project, options: PromoteOptions = {}): Promise<void> {
  const serverUrl = updateServerOf(project).replace(/\/+$/, "");
  const response = await fetch(`${serverUrl}/channels/promote`, {
    method: "POST",
    headers: { ...authHeaders(), "content-type": "application/json" },
    body: JSON.stringify({
      from: options.from ?? "canary",
      to: options.to ?? "lkgr",
      version: options.version,
      force: options.force,
    }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Promotion refused (${response.status}): ${text}`);
  if (options.json) {
    console.log(text);
    return;
  }
  const result = JSON.parse(text) as { from: string; to: string; promoted: Record<string, number>; notified: number };
  const summary = Object.entries(result.promoted)
    .map(([target, ver]) => `${target}=v${ver}`)
    .join(", ");
  console.log(`Promoted ${result.from} -> ${result.to} (${summary}), notified ${result.notified} running app(s)`);
}

export interface IncidentsOptions {
  openOnly?: boolean;
  id?: string;
  save?: string;
  resolveId?: string;
  json?: boolean;
}

/** Lists, exports deterministic recordings from, or resolves crash incidents reported by live apps. */
export async function incidentsCommand(project: Project, options: IncidentsOptions = {}): Promise<void> {
  const serverUrl = updateServerOf(project).replace(/\/+$/, "");
  if (options.resolveId) {
    const res = await fetch(`${serverUrl}/incidents/${encodeURIComponent(options.resolveId)}/resolve`, {
      method: "POST",
      headers: { ...authHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ note: "resolved via doomed cli" }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Could not resolve incident (${res.status}): ${text}`);
    console.log(options.json ? text : `Resolved incident ${options.resolveId}`);
    return;
  }

  if (options.id) {
    const res = await fetch(`${serverUrl}/incidents/${encodeURIComponent(options.id)}`);
    if (!res.ok) throw new Error(`Incident not found (${res.status}): ${await res.text()}`);
    const incident = (await res.json()) as CrashIncident;
    if (options.save) {
      if (!incident.recording) throw new Error(`Incident ${incident.id} has no deterministic recording attached`);
      const target = resolve(project.directory, options.save);
      await mkdir(dirname(target), { recursive: true });
      await Bun.write(target, formatRecordingJsonl(incident.recording));
      if (!options.json) console.log(`Saved ${incident.recording.entries.length} steps to ${options.save}. Replay with: doomed open ${options.save}`);
    }
    if (options.json) console.log(JSON.stringify(incident, null, 2));
    else if (!options.save) {
      console.log(`${incident.id} [${incident.status}] ${incident.channel} v${incident.version} (${incident.stage}): ${incident.reason}`);
    }
    return;
  }

  const query = options.openOnly ? "?status=open" : "";
  const res = await fetch(`${serverUrl}/incidents${query}`);
  if (!res.ok) throw new Error(`Could not list incidents (${res.status}): ${await res.text()}`);
  const payload = (await res.json()) as { incidents: CrashIncident[] };
  if (options.json) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  if (payload.incidents.length === 0) {
    console.log("No incidents");
    return;
  }
  for (const inc of payload.incidents) {
    const rec = inc.recording ? ` (${inc.recording.entries.length} replay steps)` : "";
    console.log(`${inc.id}  [${inc.status}]  ${inc.channel}  v${inc.version} -> v${inc.fallbackVersion ?? 0}  ${inc.stage}${rec}  ${inc.reason}`);
  }
}
