/** @jsxImportSource doomed */
// A crash report comes from anyone, so it can't move a channel, and what it has in it is private.
import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { signEd25519 } from "@doomed/cli/keys";
import { dataDirectory } from "@doomed/protocol/data-directory";
import { Engine, redactEntry, type Entry } from "@doomed/ui/engine";
import { stateText } from "@doomed/ui/inspect";
import { readRecording, recordingPath, startRecording } from "@doomed/ui/inspect/recording";
import { startApp } from "@doomed/ui/start";
import { readCrashRecordingTail } from "@doomed/updater/incidents";
import { receiptSigningPayload, verifyCheckReceipt, type DoomedCheckReceipt } from "@doomed/updater/receipt";
import * as receipts from "@doomed/updater/receipt";
import { createRelease } from "@doomed/updater/release";
import { startUpdateServer } from "@doomed/updater/server";
import { app, collection, defineSync, feature, flag, list, map, number, optional, Press, record, secret, text } from "../src";

const APP = "com.test.incidents";
const TARGET = "test-x64";
const TOKEN = "publish-token";
const keys = generateKeyPairSync("ed25519");
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function whole(version: number, treeSha?: string) {
  const executable = new Uint8Array(16).fill(version);
  return createRelease({ app: APP, target: TARGET, version, contract: "c", treeSha }, executable, zstdCompressSync(executable), keys.privateKey);
}

async function serve(options: { publishToken?: string; requireReceipt?: boolean; directory?: string } = { publishToken: TOKEN }) {
  const directory = options.directory ?? mkdtempSync(join(tmpdir(), "doomed-incidents-"));
  const server = await startUpdateServer({ app: APP, publicKey: keys.publicKey, port: 0, ...options, directory });
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }), () => server.stop());
  const send = (path: string, body: unknown, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) =>
    fetch(`${server.url}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  return {
    directory,
    stop: server.stop,
    send,
    get: (path: string, headers: Record<string, string> = {}) => fetch(`${server.url}${path}`, { headers }),
    publish: async (channel: string, version: number) => expect((await send(`releases?channel=${channel}`, [whole(version)])).status).toBe(200),
    report: (version: number, more: object = {}) =>
      send("incidents", { app: APP, target: TARGET, version, channel: "stable", reason: "boom", stage: "trial", ...more }, {}),
    channels: async () => {
      const { channels } = (await (await fetch(`${server.url}channels`)).json()) as { channels: Record<string, Record<string, number>> };
      return Object.fromEntries(Object.entries(channels).map(([name, versions]) => [name, versions[TARGET]]));
    },
    /** What an app that has version 0 is sent. */
    versionsFor: async (channel: string) => {
      const response = await fetch(`${server.url}updates?target=${TARGET}&after=0&channel=${channel}`);
      const reader = response.body!.getReader();
      let sent = "";
      while (!sent.includes("event: newest")) sent += Buffer.from((await reader.read()).value!).toString();
      await reader.cancel();
      return [...sent.matchAll(/^event: release\ndata: (.*)$/gm)].map(([, data]) => JSON.parse(JSON.parse(data!).payload).version);
    },
  };
}

describe("crash reports and channels", () => {
  test("a report without a token moves no channel, and stops only the promotion of that version", async () => {
    const server = await serve();
    await server.publish("stable", 1);
    await server.publish("stable", 2);
    await server.publish("canary", 3);
    expect((await server.report(2, { fallbackVersion: 3 })).status).toBe(201);
    expect((await server.report(3, { channel: "canary", fallbackVersion: 1 })).status).toBe(201);
    expect(await server.channels()).toEqual({ stable: 2, canary: 3 });
    expect(await server.versionsFor("stable")).toEqual([2]);
    expect((await server.send("channels/promote", { from: "canary", to: "stable" })).status).toBe(409);
  });

  test("a confirmed report moves each channel back to a version that was released on it, also after a restart", async () => {
    const server = await serve();
    await server.publish("stable", 1);
    await server.publish("canary", 2);
    await server.publish("canary", 3);
    expect((await server.send("channels/promote", { from: "canary", to: "stable" })).status).toBe(200);
    const { id } = await (await server.report(3, { fallbackVersion: 2 })).json() as { id: string };
    expect((await server.send(`incidents/${id}/confirm`, {}, {})).status).toBe(401);
    const confirmed = await server.send(`incidents/${id}/confirm`, {});
    expect(await confirmed.json()).toMatchObject({ rolledBack: { stable: 1, canary: 2 } });
    expect(await server.versionsFor("stable")).toEqual([1]);
    expect(await server.versionsFor("canary")).toEqual([2]);

    await server.stop();
    const again = await serve({ publishToken: TOKEN, directory: server.directory });
    expect(await again.channels()).toEqual({ stable: 1, canary: 2 });
    const second = await (await again.report(1)).json() as { id: string };
    expect(await (await again.send(`incidents/${second.id}/confirm`, {})).json()).toMatchObject({ rolledBack: { stable: 0 } });
    expect(await again.versionsFor("stable")).toEqual([]);
  });

  test("a server from before channels kept their versions still goes back", async () => {
    const server = await serve();
    await server.publish("stable", 1);
    await server.publish("stable", 2);
    await server.stop();
    const file = join(server.directory, "channels.json");
    const { released: _, ...old } = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify(old));
    const again = await serve({ publishToken: TOKEN, directory: server.directory });
    const { id } = await (await again.report(2)).json() as { id: string };
    await again.send(`incidents/${id}/confirm`, {});
    expect(await again.channels()).toEqual({ stable: 1 });
  });

  test("reports about unknown versions, too many reports and huge ones are refused", async () => {
    const server = await serve();
    await server.publish("stable", 1);
    expect((await server.report(9)).status).toBe(404);
    expect((await server.report(1, { reason: "x".repeat(9_000_000) })).status).toBe(413);
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await server.report(1)).status);
    expect(statuses).toEqual([...Array(10).fill(201), 429, 429]);
  });

  test("only the token reads incidents, and without one only this computer", async () => {
    const server = await serve();
    await server.publish("stable", 1);
    const { id } = await (await server.report(1)).json() as { id: string };
    for (const path of ["incidents", `incidents/${id}`]) {
      expect((await server.get(path)).status).toBe(401);
      expect((await server.get(path, { authorization: `Bearer ${TOKEN}` })).status).toBe(200);
    }

    const open = await serve({});
    expect((await open.get("incidents")).status).toBe(200);
    const elsewhere: Record<string, string>[] = [{ "x-forwarded-for": "203.0.113.7" }, { origin: "https://example.com" }, { host: "updates.example.com" }];
    for (const headers of elsewhere) {
      expect((await open.get("incidents", headers)).status).toBe(403);
    }
    expect((await open.send("channels/promote", {}, { "x-forwarded-for": "203.0.113.7" })).status).toBe(403);
  });
});

describe("what a recording keeps out", () => {
  const login = record({ user: text(), password: secret() });

  test("secret() is redacted at any depth, in recordings, steps and state", () => {
    const Login = feature("login", {
      state: { one: login, all: list(login), byName: map(login), maybe: optional(login), codes: list(secret()) },
      actions: {
        save: {
          input: { one: login, codes: list(secret()) },
          run: (s, { one, codes }) => {
            Object.assign(s, { one, all: [one], byName: { a: one }, maybe: one, codes });
            s.one.password = `${one.password}!`;
          },
        },
      },
      view: () => null,
    });
    const def = app({ title: "Login", features: [Login], view: () => <Login /> });
    const engine = new Engine(def);
    const one = { user: "ada", password: "hunter2" };
    const entry: Entry = { type: "action", name: "login.save", input: { one, codes: ["hunter2"] }, by: "person", at: 1, seed: 1 };
    const outcome = engine.apply(structuredClone(entry));
    expect(engine.state.login.one.password).toBe("hunter2!");
    const set: Entry = { type: "set", name: "login", value: engine.state.login, at: 2, seed: 2 };
    const seen = [redactEntry(def, entry), redactEntry(def, set), outcome.label, outcome.changes, stateText(engine)].map((one) => JSON.stringify(one));
    for (const shown of seen) expect(shown).not.toContain("hunter2");
    expect(seen[0]).toContain('"user":"ada","password":"[redacted]"');
    expect(outcome.changes).toContain("login.codes: [redacted]");
  });

  test("a running app records synced rows without their content, and the recording still finds its rows", () => {
    const sync = defineSync({
      collections: { people: collection("people", { name: text(), boss: text(), age: number(), isIn: flag() }, { indexes: { byBoss: ["boss"] } }) },
      presence: { state: { mood: text() } },
      mutators: { add: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.people.put({ id, name, boss: "", age: 0, isIn: false }) } },
    });
    const People = feature("people", {
      sync,
      state: { picked: text() },
      actions: { pick: { run: (s, _, { db }) => { s.picked = db.people.by("byBoss", "p1")[0]!.id; } } },
      checks: { "the picked one exists": (s, db) => s.picked === "" || db.people.has(s.picked) },
      view: (_, a) => <Press label="Pick" onPress={() => a.pick()} />,
    });
    const def = app({ title: "People", sync, features: [People], view: () => <People /> });
    const id = `com.doomed.test.rows.${randomUUID()}`;
    cleanups.push(() => rmSync(dataDirectory(id), { recursive: true, force: true }));
    let tell: (event: any) => void = () => {};
    let onEvent: (event: any) => void = () => {};
    let drawn: any[] = [];
    const window: any = { width: 300, height: 200, draw: (shapes: any[]) => void (drawn = shapes), setTitle() {}, copy() {}, onEvent: (to: any) => void (onEvent = to) };
    const state: any = {};
    const open = () => startApp(def, { id, version: 1 }, { window, sync: { send() {}, onEvent: (to) => void (tell = to) }, state }, false);
    const row = (value: object) => ({ op: "put" as const, collection: "people", value });
    const stop = open();
    tell({ type: "pulled", response: { cookie: 1, lastMutationIds: {}, patch: [row({ id: "p1", name: "Ada Private", boss: "", age: 41, isIn: true }), row({ id: "p2", name: "Bob Private", boss: "p1", age: 42, isIn: true })] } });
    tell({ type: "presence:snapshot", peers: [{ clientId: "c", seq: 1, cursor: null, state: { mood: "Private mood" }, updatedAt: 1 }] });
    const button = drawn.find((shape) => shape.text === "Pick");
    onEvent({ type: "down", x: button.x + 2, y: button.y + 2, clicks: 1, shift: false });
    onEvent({ type: "up", x: button.x + 2, y: button.y + 2 });
    const check = () => {
      const file = readFileSync(recordingPath(id), "utf8");
      expect(file).not.toContain("Private");
      expect(file).not.toMatch(/4[12]\b(?=[,}])/);
      const { from, entries } = readRecording(recordingPath(id));
      const replay = new Engine(def, from);
      for (const entry of entries) expect(replay.apply(entry)).toMatchObject({ failedChecks: [] });
      expect(replay.state.people.picked).toBe("p2");
      expect(replay.db().people.get("p1").isIn).toBe(true);
    };
    check();
    stop();
    // The next version starts its recording from what this one knew.
    cleanups.push(open());
    expect(readFileSync(recordingPath(id), "utf8")).toContain('"p2"');
    check();
  });
});

test("the end of a long recording replays to the state that the app had", () => {
  const Counter = feature("counter", {
    state: { count: number(), rolls: list(number()) },
    actions: { add: { run: (s, _, { random }) => { s.count++; s.rolls = [...s.rolls.slice(-50), random()]; } } },
    view: () => null,
  });
  const def = app({ title: "Counter", features: [Counter], view: () => <Counter /> });
  const id = `com.doomed.test.long.${randomUUID()}`;
  cleanups.push(() => rmSync(dataDirectory(id), { recursive: true, force: true }));
  const engine = new Engine(def, undefined, false);
  const write = startRecording(recordingPath(id), undefined, () => engine.snapshot());
  let steps = 0;
  const run = (count: number) => {
    for (let i = 0; i < count; i++) {
      const entry: Entry = { type: "action", name: "counter.add", by: "person", at: ++steps, seed: steps };
      write(entry);
      engine.apply(entry);
    }
  };
  for (const more of [150, 150, 700, 1_000]) {
    run(more);
    const { from, entries } = readCrashRecordingTail(id)!;
    const replay = new Engine(def, from);
    for (const entry of entries) replay.apply(entry);
    expect(replay.state).toEqual(engine.state);
  }
  expect(readCrashRecordingTail(id)!.entries.length).toBeLessThan(1_000);
  expect(readRecording(recordingPath(id)).entries).toHaveLength(2_000);
  write.close();
});

describe("check receipts", () => {
  function receiptFor(treeSha: string, ok = true): DoomedCheckReceipt {
    const veinReceipt: any = { bundle_id: "b", check_name: "c", tree_sha: treeSha, test_suite_sha: "s", env_fingerprint: "e", exit_code: 0, log_digest: "d" };
    const payload = receiptSigningPayload(veinReceipt);
    const receipt: any = {
      schemaVersion: 1, app: APP, treeSha, savedShapeCompatible: ok, savedShapeIssues: ok ? [] : ["count was removed"],
      checks: { mutation: { ok, killed: 1, total: 4, killRate: 0.25, minKillRate: 0.5 } }, ok, payload, signature: signEd25519(payload, keys.privateKey), veinReceipt,
    };
    // Not there in the code that this test was first run with.
    const signedText = (receipts as any).receiptSignedText;
    return signedText ? { ...receipt, receiptSignature: signEd25519(signedText(receipt), keys.privateKey) } : receipt;
  }

  test("a failing receipt can't be changed to say that it passed", () => {
    const failed = receiptFor("tree_1", false);
    expect(verifyCheckReceipt(failed, APP, keys.publicKey)).toMatchObject({ code: "check_failed" });
    const { ok, checks, savedShapeCompatible, savedShapeIssues } = receiptFor("tree_1");
    expect(verifyCheckReceipt({ ...failed, ok, checks, savedShapeCompatible, savedShapeIssues }, APP, keys.publicKey)).toMatchObject({ code: "bad_signature" });
    const { receiptSignature: _, ...old } = receiptFor("tree_1");
    expect(verifyCheckReceipt(old, APP, keys.publicKey)).toMatchObject({ code: "bad_signature" });
    // Tools can write the same receipt with its keys in another order.
    const reordered = Object.fromEntries(Object.entries(receiptFor("tree_1")).reverse());
    expect(verifyCheckReceipt(reordered, APP, keys.publicKey)).toEqual({ ok: true });
  });

  test("the server takes a receipt only with releases of the same code", async () => {
    const server = await serve({ publishToken: TOKEN, requireReceipt: true });
    const publish = async (release: unknown) => (await server.send("releases", { releases: [release], receipt: receiptFor("tree_1") })).status;
    expect(await publish(whole(1, "tree_2"))).toBe(403);
    expect(await publish(whole(1))).toBe(403);
    expect(await publish(whole(1, "tree_1"))).toBe(200);
  });
});
