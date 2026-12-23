// Keeps every update, manages canary/lkgr/stable release channels, verifies signed check receipts,
// and ingests deterministic crash rollback incidents for automatic quarantine.
import { timingSafeEqual, type KeyObject } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { CrashIncident, CrashIncidentInput } from "./incidents";
import { verifyCheckReceipt, type DoomedCheckReceipt } from "./receipt";
import { applyRelease, verifyRelease, type Release, type SignedRelease } from "./release";

const HEARTBEAT_MS = 15_000;
const DEFAULT_CHANNEL = "stable";

export interface UpdateServerOptions {
  app: string;
  /** The server can check releases but not make them, so breaking into it isn't enough to send one. */
  publicKey: KeyObject;
  /** The folder that keeps the releases when the server restarts. */
  directory: string;
  port: number;
  hostname?: string;
  /** Optional bearer token required on mutating control endpoints (`POST /releases`, `POST /channels/promote`, `POST /incidents/:id/resolve`). */
  publishToken?: string;
  /** When true, `POST /releases` requires a valid Ed25519-signed `DoomedCheckReceipt`. */
  requireReceipt?: boolean;
}

interface Stored {
  signed: SignedRelease;
  version: number;
  target: string;
  from?: number;
}

interface Connection {
  stream: ReadableStreamDefaultController<Uint8Array>;
  target: string;
  channel: string;
  /** What the app has once it has read everything that was sent. */
  version: number;
}

interface PersistedChannels {
  /** channel -> target -> active version ceiling */
  channels: Record<string, Record<string, number>>;
  /** target -> version (as string) -> blocking incident ids */
  quarantined: Record<string, Record<string, string[]>>;
}

const encoder = new TextEncoder();
const event = (name: string, data: unknown) => encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const sizeOf = (steps: Stored[]) => steps.reduce((sum, { signed }) => sum + signed.content.length, 0);
const heartbeat = encoder.encode(": still here\n\n");

/**
 * Delta keys are unique by `(target, from)`; whole executables are kept per `(target, version)`
 * so distinct channels (`canary` vs `lkgr` vs `stable`) never clobber each other's full binary.
 */
const deltaKeyOf = (target: string, from: number) => `${target}-from-${from}`;
const wholeKeyOf = (target: string, version: number) => `${target}-whole-${version}`;

function tokenMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sanitizeChannel(raw: string | null | undefined): string {
  const name = (raw ?? DEFAULT_CHANNEL).trim().toLowerCase();
  if (!name || !/^[a-z0-9_-]{1,32}$/.test(name)) return DEFAULT_CHANNEL;
  return name;
}

export async function startUpdateServer({
  app,
  publicKey,
  directory,
  port,
  hostname = "localhost",
  publishToken,
  requireReceipt = false,
}: UpdateServerOptions) {
  const connections = new Set<Connection>();
  const deltas = new Map<string, Stored>();
  const wholes = new Map<string, Stored>();
  const knownVersions = new Map<string, Set<number>>();
  const incidents = new Map<string, CrashIncident>();
  const channelState: PersistedChannels = { channels: {}, quarantined: {} };

  const channelsFile = join(directory, "channels.json");
  const incidentsDir = join(directory, "incidents");

  function recordKnownVersion(target: string, version: number): void {
    let set = knownVersions.get(target);
    if (!set) {
      set = new Set();
      knownVersions.set(target, set);
    }
    set.add(version);
  }

  function isQuarantined(target: string, version: number): boolean {
    const ids = channelState.quarantined[target]?.[String(version)];
    return Boolean(ids && ids.length > 0);
  }

  function getChannelVersion(channel: string, target: string): number {
    return channelState.channels[channel]?.[target] ?? 0;
  }

  function setChannelVersion(channel: string, target: string, version: number): void {
    channelState.channels[channel] ??= {};
    channelState.channels[channel]![target] = version;
  }

  function highestHealthyVersionBelow(target: string, beforeVersion: number): number {
    const versions = [...(knownVersions.get(target) ?? [])].filter((v) => v < beforeVersion && !isQuarantined(target, v));
    versions.sort((a, b) => b - a);
    return versions[0] ?? 0;
  }

  async function saveChannelState(): Promise<void> {
    const tmp = `${channelsFile}.${Date.now()}.${Math.random().toString(36).slice(2)}.partial`;
    await Bun.write(tmp, JSON.stringify(channelState, null, 2));
    await rename(tmp, channelsFile);
  }

  async function saveIncident(incident: CrashIncident): Promise<void> {
    await mkdir(incidentsDir, { recursive: true });
    const file = join(incidentsDir, `${incident.id}.json`);
    const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2)}.partial`;
    await Bun.write(tmp, JSON.stringify(incident, null, 2));
    await rename(tmp, file);
  }

  await mkdir(directory, { recursive: true });
  const loadedMaxByTarget = new Map<string, number>();
  for (const name of await readdir(directory)) {
    if (!name.endsWith(".json") || name === "channels.json") continue;
    try {
      const signed: SignedRelease = await Bun.file(join(directory, name)).json();
      const release = verifyRelease(signed, app, publicKey);
      const stored: Stored = { signed, version: release.version, target: release.target, from: release.from };
      if (release.from === undefined) wholes.set(wholeKeyOf(release.target, release.version), stored);
      else deltas.set(deltaKeyOf(release.target, release.from), stored);
      recordKnownVersion(release.target, release.version);
      loadedMaxByTarget.set(release.target, Math.max(loadedMaxByTarget.get(release.target) ?? 0, release.version));
    } catch (error) {
      console.error(`Ignored ${name}, because apps wouldn't accept it.`, error);
    }
  }

  if (existsSync(channelsFile)) {
    try {
      const saved = (await Bun.file(channelsFile).json()) as Partial<PersistedChannels>;
      if (saved.channels) channelState.channels = saved.channels;
      if (saved.quarantined) channelState.quarantined = saved.quarantined;
    } catch (error) {
      console.error("Ignored malformed channels.json:", error);
    }
  } else {
    for (const [target, maxVer] of loadedMaxByTarget) {
      setChannelVersion(DEFAULT_CHANNEL, target, maxVer);
    }
  }

  if (existsSync(incidentsDir)) {
    for (const name of await readdir(incidentsDir)) {
      if (!name.endsWith(".json")) continue;
      try {
        const inc = (await Bun.file(join(incidentsDir, name)).json()) as CrashIncident;
        if (inc && typeof inc.id === "string") incidents.set(inc.id, inc);
      } catch (error) {
        console.error(`Ignored malformed incident ${name}:`, error);
      }
    }
  }

  function stepsFrom(target: string, version: number, maxVersion: number): Stored[] {
    if (version >= maxVersion) return [];
    const next = deltas.get(deltaKeyOf(target, version));
    if (!next || next.version > maxVersion || isQuarantined(target, next.version)) return [];
    return [next, ...stepsFrom(target, next.version, maxVersion)];
  }

  function bestWholeUpTo(target: string, maxVersion: number): Stored | undefined {
    let best: Stored | undefined;
    for (const stored of wholes.values()) {
      if (stored.target !== target) continue;
      if (stored.version > maxVersion || isQuarantined(target, stored.version)) continue;
      if (!best || stored.version > best.version) best = stored;
    }
    return best;
  }

  function safeEnqueue(connection: Connection, chunk: Uint8Array): boolean {
    try {
      connection.stream.enqueue(chunk);
      return true;
    } catch {
      connections.delete(connection);
      return false;
    }
  }

  /** Sends the updates that lead from the app's version to the channel's newest healthy version, in order. */
  function catchUp(connection: Connection): void {
    const { target, version, channel } = connection;
    const maxVersion = getChannelVersion(channel, target);
    if (maxVersion <= version) {
      safeEnqueue(connection, event("newest", connection.version));
      return;
    }
    const whole = bestWholeUpTo(target, maxVersion);
    let steps = stepsFrom(target, version, maxVersion);
    if (whole && whole.version > version) {
      const viaWhole = [whole, ...stepsFrom(target, whole.version, maxVersion)];
      const isBehind = (steps.at(-1)?.version ?? version) < viaWhole.at(-1)!.version;
      if (isBehind || sizeOf(viaWhole) < sizeOf(steps)) steps = viaWhole;
    }
    for (const { signed, version: stepVersion } of steps) {
      if (!safeEnqueue(connection, event("release", signed))) return;
      connection.version = stepVersion;
    }
    safeEnqueue(connection, event("newest", connection.version));
  }

  function checkAuth(request: Request): Response | undefined {
    if (!publishToken) return undefined;
    const auth = request.headers.get("authorization");
    const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!tokenMatches(token, publishToken)) return new Response("Unauthorized", { status: 401 });
    return undefined;
  }

  let writeLock = Promise.resolve();

  function serialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = writeLock.then(fn);
    writeLock = next.then(
      () => {},
      () => {},
    );
    return next;
  }

  async function add(body: unknown, channel: string, headerReceipt?: DoomedCheckReceipt): Promise<Response> {
    let signed: unknown = body;
    let receipt: DoomedCheckReceipt | undefined = headerReceipt;
    if (body && typeof body === "object" && !Array.isArray(body) && "releases" in body) {
      const envelope = body as { releases?: unknown; receipt?: DoomedCheckReceipt };
      signed = envelope.releases;
      receipt = envelope.receipt ?? receipt;
    }

    if (requireReceipt && !receipt) {
      return new Response("A signed Doomed check receipt is required to publish", { status: 400 });
    }
    if (receipt) {
      const verified = verifyCheckReceipt(receipt, app, publicKey);
      if (!verified.ok) {
        const status = verified.code === "bad_signature" || verified.code === "wrong_app" ? 403 : 400;
        return new Response(verified.reason, { status });
      }
    }

    if (!Array.isArray(signed) || signed.length === 0) {
      return new Response("Release payload must be a non-empty array", { status: 400 });
    }
    let added: { key: string; isWhole: boolean; stored: Stored }[];
    const seenKeys = new Set<string>();
    try {
      added = signed.map((one: SignedRelease) => {
        if (!one || typeof one.payload !== "string" || typeof one.signature !== "string" || typeof one.content !== "string") {
          throw new Error("Invalid release entry");
        }
        const release = verifyRelease(one, app, publicKey);
        if (release.from !== undefined && release.version <= release.from) {
          throw new Error(`Invalid release version ${release.version} <= from ${release.from}`);
        }
        if (release.from === undefined) {
          // Verify whole-binary content integrity before storing so tampered content cannot poison the key.
          applyRelease(release, one.content, undefined);
        }
        const isWhole = release.from === undefined;
        const key = isWhole ? wholeKeyOf(release.target, release.version) : deltaKeyOf(release.target, release.from!);
        if (seenKeys.has(key)) throw new Error(`Duplicate release key: ${key}`);
        seenKeys.add(key);
        return { key, isWhole, stored: { signed: one, version: release.version, target: release.target, from: release.from } };
      });
    } catch (error) {
      const msg = `${error}`;
      const isSig = msg.includes("signature") || msg.includes("not ");
      return new Response(msg, { status: isSig ? 403 : 400 });
    }

    return serialized(async () => {
      if (added.some(({ key, isWhole }) => (!isWhole && deltas.has(key)) || (isWhole && wholes.has(key)))) {
        return new Response("Another update was already made from the same version", { status: 409 });
      }
      for (const { key, stored } of added) {
        const file = join(directory, `${key}.json`);
        const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2)}.partial`;
        await Bun.write(tmp, JSON.stringify(stored.signed));
        await rename(tmp, file);
      }
      const touchedTargets = new Map<string, number>();
      for (const { key, isWhole, stored } of added) {
        if (isWhole) wholes.set(key, stored);
        else deltas.set(key, stored);
        recordKnownVersion(stored.target, stored.version);
        touchedTargets.set(stored.target, Math.max(touchedTargets.get(stored.target) ?? 0, stored.version));
      }
      for (const [target, version] of touchedTargets) {
        if (version > getChannelVersion(channel, target)) {
          setChannelVersion(channel, target, version);
        }
      }
      await saveChannelState();
      let channelConnected = 0;
      for (const conn of [...connections]) {
        if (conn.channel === channel) {
          channelConnected++;
          catchUp(conn);
        }
      }
      const version = Math.max(...added.map((a) => a.stored.version));
      return Response.json({
        connected: channelConnected,
        totalConnected: connections.size,
        channel,
        version,
        receiptVerified: Boolean(receipt),
      });
    });
  }

  async function promote(body: unknown): Promise<Response> {
    if (!body || typeof body !== "object") return new Response("Invalid JSON body", { status: 400 });
    const req = body as { from?: string; to?: string; target?: string; version?: number; force?: boolean };
    const fromChannel = sanitizeChannel(req.from ?? "canary");
    const toChannel = sanitizeChannel(req.to ?? "lkgr");
    const force = Boolean(req.force);

    return serialized(async () => {
      const fromMap = channelState.channels[fromChannel] ?? {};
      const targets = req.target ? [req.target] : Object.keys(fromMap);
      if (targets.length === 0) {
        return new Response(`No releases found on channel "${fromChannel}"`, { status: 404 });
      }
      const promoted: Record<string, number> = {};
      for (const target of targets) {
        const version = req.version ?? fromMap[target] ?? 0;
        if (version <= 0 || !knownVersions.get(target)?.has(version)) {
          return new Response(`Version ${version} is not available for target "${target}"`, { status: 404 });
        }
        if (isQuarantined(target, version) && !force) {
          const blocking = channelState.quarantined[target]![String(version)]!;
          return Response.json(
            {
              error: `Version ${version} (${target}) is quarantined by open crash incident(s): ${blocking.join(", ")}`,
              quarantined: true,
              incidents: blocking,
            },
            { status: 409 },
          );
        }
        setChannelVersion(toChannel, target, version);
        promoted[target] = version;
      }
      await saveChannelState();
      let notified = 0;
      for (const conn of [...connections]) {
        if (conn.channel === toChannel) {
          notified++;
          catchUp(conn);
        }
      }
      return Response.json({ from: fromChannel, to: toChannel, promoted, notified });
    });
  }

  async function ingestIncident(body: unknown): Promise<Response> {
    if (!body || typeof body !== "object") return new Response("Invalid JSON body", { status: 400 });
    const input = body as Partial<CrashIncidentInput>;
    if (input.app !== app) return new Response(`Incident is for ${input.app}, not ${app}`, { status: 403 });
    if (typeof input.target !== "string" || typeof input.version !== "number" || typeof input.reason !== "string") {
      return new Response("Incident requires app, target, version, and reason", { status: 400 });
    }
    const channel = sanitizeChannel(input.channel);
    const incident: CrashIncident = {
      id: `inc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      app,
      target: input.target,
      version: input.version,
      fallbackVersion: input.fallbackVersion,
      channel,
      reason: input.reason,
      stage: input.stage ?? "trial",
      timestamp: input.timestamp ?? Date.now(),
      status: "open",
      recording: input.recording,
      exploreToken: input.exploreToken ?? null,
    };

    return serialized(async () => {
      incidents.set(incident.id, incident);
      await saveIncident(incident);

      // Quarantine the crashing version so it cannot be served or promoted to lkgr/stable.
      channelState.quarantined[incident.target] ??= {};
      const key = String(incident.version);
      const list = channelState.quarantined[incident.target]![key] ?? [];
      if (!list.includes(incident.id)) list.push(incident.id);
      channelState.quarantined[incident.target]![key] = list;

      // Roll back the channel pointer if it is currently serving the broken version.
      let rolledBackTo: number | undefined;
      if (getChannelVersion(channel, incident.target) === incident.version) {
        const fallback =
          incident.fallbackVersion && !isQuarantined(incident.target, incident.fallbackVersion)
            ? incident.fallbackVersion
            : highestHealthyVersionBelow(incident.target, incident.version);
        setChannelVersion(channel, incident.target, fallback);
        rolledBackTo = fallback;
      }
      await saveChannelState();
      return Response.json({ incident, quarantined: true, rolledBackTo }, { status: 201 });
    });
  }

  async function resolveIncident(id: string, body: unknown): Promise<Response> {
    const note = body && typeof body === "object" && "note" in body ? String((body as { note?: unknown }).note ?? "") : "";
    return serialized(async () => {
      const incident = incidents.get(id);
      if (!incident) return new Response(`Incident not found: ${id}`, { status: 404 });
      incident.status = "resolved";
      incident.resolvedAt = Date.now();
      if (note) incident.resolutionNote = note;
      await saveIncident(incident);

      const qMap = channelState.quarantined[incident.target];
      const key = String(incident.version);
      if (qMap?.[key]) {
        qMap[key] = qMap[key]!.filter((incId) => incId !== id);
        if (qMap[key]!.length === 0) delete qMap[key];
      }
      await saveChannelState();
      return Response.json({ incident });
    });
  }

  const timer = setInterval(() => {
    for (const conn of [...connections]) safeEnqueue(conn, heartbeat);
  }, HEARTBEAT_MS);

  const server = Bun.serve({
    port,
    hostname,
    // Connections stay open for as long as the app runs.
    idleTimeout: 0,
    routes: {
      "/updates": {
        GET: (request) => {
          const query = new URL(request.url).searchParams;
          const channel = sanitizeChannel(query.get("channel"));
          let connection: Connection;
          const body = new ReadableStream<Uint8Array>({
            start(stream) {
              connection = { stream, target: query.get("target") ?? "", channel, version: Number(query.get("after")) };
              connections.add(connection);
              catchUp(connection);
            },
            cancel() {
              connections.delete(connection);
            },
          });
          return new Response(body, {
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-store",
              "X-Accel-Buffering": "no",
            },
          });
        },
      },
      "/releases": {
        POST: async (request) => {
          const denied = checkAuth(request);
          if (denied) return denied;
          const url = new URL(request.url);
          const channel = sanitizeChannel(url.searchParams.get("channel") ?? request.headers.get("x-doomed-channel"));
          let headerReceipt: DoomedCheckReceipt | undefined;
          const rawReceiptHeader = request.headers.get("x-doomed-receipt");
          if (rawReceiptHeader) {
            try {
              headerReceipt = JSON.parse(Buffer.from(rawReceiptHeader, "base64").toString("utf8"));
            } catch {
              return new Response("Malformed x-doomed-receipt header", { status: 400 });
            }
          }
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return new Response("Invalid JSON", { status: 400 });
          }
          return add(body, channel, headerReceipt);
        },
      },
      "/channels": {
        GET: () =>
          Response.json({
            app,
            channels: channelState.channels,
            quarantined: channelState.quarantined,
          }),
      },
      "/channels/promote": {
        POST: async (request) => {
          const denied = checkAuth(request);
          if (denied) return denied;
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return new Response("Invalid JSON", { status: 400 });
          }
          return promote(body);
        },
      },
      "/incidents": {
        GET: (request) => {
          const query = new URL(request.url).searchParams;
          const status = query.get("status");
          const version = query.get("version");
          let list = [...incidents.values()].sort((a, b) => b.timestamp - a.timestamp);
          if (status === "open" || status === "resolved") list = list.filter((i) => i.status === status);
          if (version) list = list.filter((i) => String(i.version) === version);
          return Response.json({ incidents: list });
        },
        POST: async (request) => {
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return new Response("Invalid JSON", { status: 400 });
          }
          return ingestIncident(body);
        },
      },
      "/incidents/:id": {
        GET: (request) => {
          const incident = incidents.get(request.params.id);
          if (!incident) return new Response("Incident not found", { status: 404 });
          return Response.json(incident);
        },
      },
      "/incidents/:id/resolve": {
        POST: async (request) => {
          const denied = checkAuth(request);
          if (denied) return denied;
          const body = await request.json().catch(() => ({}));
          return resolveIncident(request.params.id, body);
        },
      },
    },
  });

  return {
    url: server.url,
    async stop() {
      clearInterval(timer);
      await server.stop(true);
    },
  };
}
