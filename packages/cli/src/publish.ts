import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createDelta } from "@doomed/updater/delta";
import { formatRecordingJsonl, type CrashIncident } from "@doomed/updater/incidents";
import { verifyCheckReceipt, type DoomedCheckReceipt } from "@doomed/updater/receipt";
import { createRelease, TARGET, type Bundle } from "@doomed/updater/release";
import { computeProjectTreeSha } from "./agent/feature-cache";
import { compile, windowContract } from "./compile";
import { readPrivateKey, readPublicKey } from "./keys";
import { fileNameOf, outputPath, updateServerOf, type Project } from "./project";
import { addLatest, latestVersions, readLatest, removeLatest } from "./releases";
import { checkState, recordState } from "./saved-shape";
import { assembleSignedAppBundle } from "./sign";

export interface NextActionHint {
  command: string;
  description: string;
}

export class CliActionError extends Error {
  readonly errorCode: string;
  readonly remediation: string;
  readonly nextActions: NextActionHint[];

  constructor(errorCode: string, message: string, remediation: string, nextActions: NextActionHint[] = []) {
    super(message);
    this.name = "CliActionError";
    this.errorCode = errorCode;
    this.remediation = remediation;
    this.nextActions = nextActions;
  }
}

export interface PublishOptions {
  channel?: string;
  receipt?: string;
  requireReceipt?: boolean;
  json?: boolean;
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
      throw new CliActionError(
        "missing_receipt",
        `Check receipt not found at ${absReceipt}. Run \`doomed check --sign-receipt\` first.`,
        "Generate a signed Ed25519/SSHSIG check receipt for the current working tree before publishing.",
        [
          { command: "doomed check --sign-receipt --json", description: "Run full checks and write dist/check-receipt.json" },
          { command: "doomed guide delivery --json", description: "Read signed receipt & channel promotion guide" },
        ],
      );
    }
    receipt = (await Bun.file(absReceipt).json()) as DoomedCheckReceipt;
    const verified = verifyCheckReceipt(receipt, config.id, await readPublicKey(project));
    if (!verified.ok) {
      throw new CliActionError(
        "invalid_receipt",
        `Check receipt rejected before publish: ${verified.reason}`,
        "Re-generate a fresh signed receipt with this project's private key.",
        [{ command: "doomed check --sign-receipt --no-cache --json", description: "Re-sign check receipt cleanly" }],
      );
    }
    const { treeSha } = await computeProjectTreeSha(project.directory);
    if (receipt.treeSha !== treeSha) {
      throw new CliActionError(
        "stale_receipt",
        `Check receipt is stale (receipt treeSha ${receipt.treeSha} != current ${treeSha}). Re-run \`doomed check --sign-receipt\`.`,
        "Source files changed after the receipt was signed; re-run check --sign-receipt.",
        [{ command: "doomed check --sign-receipt --json", description: "Re-verify and re-sign receipt for current tree" }],
      );
    }
  }
  const privateKey = await readPrivateKey(project);

  const latest = await latestVersions(project);
  const version = Date.now();
  const compiled = await compile(project, version);
  if (receipt && (await computeProjectTreeSha(project.directory)).treeSha !== receipt.treeSha) {
    throw new CliActionError(
      "stale_receipt",
      "The code changed while it was compiled, so the check receipt isn't for this build.",
      "Re-run check --sign-receipt, and publish without changing files.",
      [{ command: "doomed check --sign-receipt --json", description: "Re-verify and re-sign receipt for current tree" }],
    );
  }

  let executable: Uint8Array;
  let bundle: Bundle | undefined;
  if (process.platform === "darwin") {
    // Sign a real `.app` bundle so live updates carry sealed `_CodeSignature/CodeResources` (and optional
    // `embedded.provisionprofile`) and match the `.dmg` bundle-signed executable for minimal deltas & amfid trust.
    const staging = outputPath(project, "publish-bundle");
    try {
      const signed = await assembleSignedAppBundle(project, compiled, staging);
      executable = await Bun.file(signed.executable).bytes();
      bundle = {
        name: fileNameOf(config),
        infoPlist: signed.infoPlist,
        codeResources: signed.codeResources,
        ...(signed.provisioningProfile && { provisioningProfile: signed.provisioningProfile }),
      };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } else {
    executable = await Bun.file(compiled).bytes();
  }

  const release = {
    app: config.id,
    target: TARGET,
    version,
    contract: await windowContract(),
    treeSha: receipt?.treeSha,
    bundle,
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
    const detail = response instanceof Error ? response.message : await response.text();
    throw new CliActionError(
      "publish_refused",
      `The update server refused the update: ${detail}`,
      "Verify update server reachability, DOOMED_PUBLISH_TOKEN, and signed check receipt.",
      [
        { command: "doomed check --sign-receipt --json", description: "Verify app and refresh signed receipt" },
        { command: "doomed guide delivery --json", description: "Inspect publish and update server requirements" },
      ],
    );
  }
  await removeLatest(project, latest);
  await recordState(project);

  const { connected, channel: publishedChannel } = (await response.json()) as { connected: number; channel?: string };
  const size = Math.max(...(deltas.length > 0 ? deltas : [whole]).map(({ content }) => content.length));
  const suffix = publishedChannel ? ` on channel ${publishedChannel}` : "";
  if (options.json) {
    const activeChannel = publishedChannel ?? channel ?? "default";
    console.log(
      JSON.stringify({
        ok: true,
        command: "publish",
        version,
        channel: activeChannel,
        bytes: size,
        connected,
        next_actions: [
          {
            command: `doomed promote --from ${activeChannel} --to lkgr --json`,
            description: `Promote v${version} from ${activeChannel} to lkgr after soak`,
          },
          {
            command: "doomed incidents --open --json",
            description: "Verify no canary rollback crash incidents occurred",
          },
        ] satisfies NextActionHint[],
      }),
    );
    return;
  }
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
  if (!response.ok) {
    const isQuarantined = response.status === 409;
    throw new CliActionError(
      isQuarantined ? "version_quarantined" : "promote_refused",
      `Promotion refused (${response.status}): ${text}`,
      isQuarantined
        ? "This release has an open crash incident and cannot be promoted until triaged and resolved."
        : "Ensure a verified release exists on the source channel before promoting.",
      isQuarantined
        ? [
            { command: "doomed incidents --open --json", description: "Inspect open rollback crash incidents blocking promotion" },
            { command: "doomed guide delivery --json", description: "Read quarantine & promotion policy" },
          ]
        : [{ command: "doomed publish --channel canary --require-receipt --json", description: "Publish a verified canary release first" }],
    );
  }
  const result = JSON.parse(text) as { from: string; to: string; promoted: Record<string, number>; notified: number };
  if (options.json) {
    console.log(
      JSON.stringify({
        ok: true,
        command: "promote",
        ...result,
        next_actions: [
          { command: "doomed incidents --open --json", description: "Monitor promoted channel for crash incidents" },
        ] satisfies NextActionHint[],
      }),
    );
    return;
  }
  const summary = Object.entries(result.promoted)
    .map(([target, ver]) => `${target}=v${ver}`)
    .join(", ");
  console.log(`Promoted ${result.from} -> ${result.to} (${summary}), notified ${result.notified} running app(s)`);
}

export interface IncidentsOptions {
  openOnly?: boolean;
  id?: string;
  save?: string;
  /** Says that the version is broken, so that channels go back to the version before. */
  confirmId?: string;
  resolveId?: string;
  json?: boolean;
}

/** Lists, exports deterministic recordings from, confirms, or resolves crash incidents reported by live apps. */
export async function incidentsCommand(project: Project, options: IncidentsOptions = {}): Promise<void> {
  const serverUrl = updateServerOf(project).replace(/\/+$/, "");
  if (options.confirmId) {
    const res = await fetch(`${serverUrl}/incidents/${encodeURIComponent(options.confirmId)}/confirm`, { method: "POST", headers: authHeaders() });
    const text = await res.text();
    if (!res.ok) throw new Error(`Could not confirm incident (${res.status}): ${text}`);
    if (options.json) {
      console.log(text);
      return;
    }
    const { incident, rolledBack } = JSON.parse(text) as { incident: CrashIncident; rolledBack: Record<string, number> };
    const moved = Object.entries(rolledBack).map(([channel, version]) => `${channel} is ${version ? `back on v${version}` : "without a version"}`);
    console.log(`Stopped serving v${incident.version}. ${moved.join(", ") || "No channel had it"}`);
    return;
  }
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
    const res = await fetch(`${serverUrl}/incidents/${encodeURIComponent(options.id)}`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`Could not get incident (${res.status}): ${await res.text()}`);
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
  const res = await fetch(`${serverUrl}/incidents${query}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`Could not list incidents (${res.status}): ${await res.text()}`);
  const payload = (await res.json()) as { incidents: CrashIncident[] };
  if (options.json) {
    const firstWithRec = payload.incidents.find((inc) => inc.recording);
    const firstOpen = payload.incidents.find((inc) => inc.status === "open") ?? payload.incidents[0];
    const next_actions: NextActionHint[] = [];
    if (firstWithRec) {
      next_actions.push(
        {
          command: `doomed incidents --id ${firstWithRec.id} --save dist/incident-${firstWithRec.id}.jsonl`,
          description: "Save deterministic crash recording for local time-travel replay",
        },
        {
          command: `doomed open dist/incident-${firstWithRec.id}.jsonl`,
          description: "Replay saved crash recording step-by-step",
        },
      );
    } else if (firstOpen) {
      next_actions.push({
        command: `doomed incidents --id ${firstOpen.id} --json`,
        description: "Inspect crash incident details",
      });
    } else {
      next_actions.push({
        command: "doomed promote --from canary --to lkgr --json",
        description: "No open incidents; safe to promote verified canary release",
      });
    }
    if (firstOpen?.status === "open" && !firstOpen.confirmedAt) {
      next_actions.push({
        command: `doomed incidents --confirm ${firstOpen.id} --json`,
        description: "Once the crash is real: stop serving this version and move its channels back",
      });
    }
    console.log(JSON.stringify({ ok: true, command: "incidents", ...payload, next_actions }, null, 2));
    return;
  }
  if (payload.incidents.length === 0) {
    console.log("No incidents");
    return;
  }
  for (const inc of payload.incidents) {
    const rec = inc.recording ? ` (${inc.recording.entries.length} replay steps)` : "";
    console.log(`${inc.id}  [${inc.status}${inc.status === "open" && inc.confirmedAt ? ", confirmed" : ""}]  ${inc.channel}  v${inc.version} -> v${inc.fallbackVersion ?? 0}  ${inc.stage}${rec}  ${inc.reason}`);
  }
}
