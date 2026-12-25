/** @jsxImportSource doomed */
// Wave 1 security, shared-memory safety, live-update server/stream/delta, and sync-server isolation tests.
import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { app, collection, defineSync, feature, Press, text } from "../src";
import { dataDirectory } from "@doomed/protocol/data-directory";
import { applyDelta } from "@doomed/updater/delta";
import { createRelease, TARGET } from "@doomed/updater/release";
import { startUpdateServer } from "@doomed/updater/server";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { SyncTransport } from "@doomed/sync/transport";
import { recordingPath, startRecording } from "@doomed/ui/inspect/recording";
import { startApp } from "@doomed/ui/start";
import { listenForReleases } from "@doomed/updater/stream";
import { ShmHost, ShmWriter } from "@doomed/window/shm";

function makeMalformedDelta(matchesBytes: number[], addedBytes: number[]): Uint8Array {
  const parts = [Uint8Array.from(matchesBytes), new Uint8Array(0), new Uint8Array(0), Uint8Array.from(addedBytes)];
  const sizes = Uint32Array.from(parts, (p) => p.length);
  return zstdCompressSync(Buffer.concat([new Uint8Array(sizes.buffer), ...parts]));
}

describe("Shared memory safety (ShmHost / ShmWriter)", () => {
  test.if(process.platform === "darwin")("ShmHost.adviseFree does not truncate the mmap file to 0 or disrupt concurrent ShmWriter slots", () => {
    const host = ShmHost.create()!;
    expect(host).toBeDefined();
    const writer = ShmWriter.open(host.info)!;
    expect(writer).toBeDefined();
    try {
      writer.beginFrame(new Set());
      const alloc = writer.alloc(64)!;
      const view = new Uint32Array(alloc.buffer, alloc.byteOffset, 16);
      view.fill(0xdeadbeef);
      writer.endFrame();

      // Idle rest calls adviseFree() while the child process still holds an active mmap.
      // It must NEVER truncate the backing file to 0 bytes (which wipes active pages and causes SIGBUS on concurrent writes).
      host.adviseFree();
      expect(statSync(host.info.path).size).toBe(host.totalBytes);
      expect(new Uint32Array(host.buffer, alloc.byteOffset, 16)[0]).toBe(0xdeadbeef);

      // Subsequent concurrent write into a fresh slot must succeed safely and be readable by host.
      writer.beginFrame(new Set());
      const next = writer.alloc(64)!;
      new Uint32Array(next.buffer, next.byteOffset, 16).fill(0x12345678);
      writer.endFrame();
      const hostSlice = new Uint32Array(host.buffer, next.byteOffset, 16);
      expect(hostSlice[0]).toBe(0x12345678);
    } finally {
      writer.close();
      host.close();
    }
  });
});

describe("Update server, stream, and delta hardening", () => {
  const keys = generateKeyPairSync("ed25519");

  test("POST /releases rejects empty arrays, tampered content, version <= from, and unauthorized publishes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-upd-sec-"));
    const server = await startUpdateServer({
      app: "com.test.upd",
      publicKey: keys.publicKey,
      directory: dir,
      port: 0,
      ...({ publishToken: "top-secret-publish-token" } as Record<string, unknown>),
    });
    try {
      // 1. Missing/invalid auth token must be rejected when publishToken is configured
      const unauth = await fetch(`${server.url}releases`, { method: "POST", body: "[]" });
      expect(unauth.status).toBe(401);

      const authHeaders = { authorization: "Bearer top-secret-publish-token" };

      // 2. Empty release array must be rejected (400) rather than broadcasting and leaking connected count
      const emptyRes = await fetch(`${server.url}releases`, { method: "POST", headers: authHeaders, body: "[]" });
      expect(emptyRes.status).toBe(400);

      // 3. Signed release with tampered `content` (SHA-256 mismatch) must be rejected and NOT lock the key
      const goodBin = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      const validWhole = createRelease(
        { app: "com.test.upd", target: TARGET, version: 1000, contract: "c1" },
        goodBin,
        zstdCompressSync(goodBin),
        keys.privateKey,
      );
      const tamperedWhole = {
        ...validWhole,
        content: Buffer.from(zstdCompressSync(new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]))).toString("base64"),
      };
      const tamperRes = await fetch(`${server.url}releases`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify([tamperedWhole]),
      });
      expect([400, 403]).toContain(tamperRes.status);

      // Real release for same version must still be accepted after rejecting tampered content
      const realRes = await fetch(`${server.url}releases`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify([validWhole]),
      });
      expect(realRes.status).toBe(200);

      // 4. version <= from must be rejected (prevents infinite recursion in stepsFrom)
      const cyclic = createRelease(
        { app: "com.test.upd", target: TARGET, from: 1000, version: 1000, contract: "c1" },
        goodBin,
        zstdCompressSync(goodBin),
        keys.privateKey,
      );
      const cyclicRes = await fetch(`${server.url}releases`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify([cyclic]),
      });
      expect(cyclicRes.status).toBe(400);
    } finally {
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("listenForReleases parses CRLF (\\r\\n) SSE streams and trailing-slash server URLs", async () => {
    const goodBin = new Uint8Array([10, 20, 30, 40]);
    const rel = createRelease(
      { app: "com.test.crlf", target: TARGET, version: 2000, contract: "c1" },
      goodBin,
      zstdCompressSync(goodBin),
      keys.privateKey,
    );
    const seenPaths: string[] = [];
    const proxy = Bun.serve({
      port: 0,
      fetch(req) {
        seenPaths.push(new URL(req.url).pathname);
        const body = `event: release\r\ndata: ${JSON.stringify(rel)}\r\n\r\nevent: newest\r\ndata: 2000\r\n\r\n`;
        return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
      },
    });
    const abort = new AbortController();
    const gotReleases: number[] = [];
    const gotNewest = Promise.withResolvers<void>();
    try {
      const listening = listenForReleases(
        `${proxy.url}`, // trailing slash from Bun.serve URL
        {
          version: () => 1000,
          onDownloadStart() {},
          async onRelease(signed) {
            gotReleases.push(JSON.parse(signed.payload).version);
          },
          onNewest() {
            gotNewest.resolve();
            abort.abort();
          },
        },
        abort.signal,
      );
      await Promise.race([
        gotNewest.promise,
        Bun.sleep(500).then(() => {
          abort.abort();
          throw new Error("Timed out waiting for CRLF SSE release");
        }),
      ]);
      await listening;
      expect(seenPaths[0]).toBe("/updates"); // must not be "//updates"
      expect(gotReleases).toEqual([2000]);
    } finally {
      abort.abort();
      proxy.stop(true);
    }
  });

  test("applyDelta rejects negative and out-of-bounds match offsets instead of silently slicing from the end", () => {
    const old = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    // match: gap=0, jump=1 (decodes to from = -1!), length=4, changes=0; trailing added=[]
    const negativeFrom = makeMalformedDelta([0, 1, 4, 0], []);
    expect(() => applyDelta(old, negativeFrom, 4)).toThrow();

    // match: gap=0, jump=20 (decodes to from = 10 > old.length), length=4, changes=0
    const pastEnd = makeMalformedDelta([0, 20, 4, 0], []);
    expect(() => applyDelta(old, pastEnd, 4)).toThrow();
  });
});

describe("Sync server multi-tenant isolation & async WS auth", () => {
  const sync = defineSync({
    collections: {
      notes: collection("notes", { owner: text(), body: text() }),
    },
    presence: { cursors: true, state: { name: text() } },
    mutators: {
      writeNote: {
        input: { id: text(), owner: text(), body: text() },
        run: (tx, row) => tx.notes.put(row),
      },
    },
  });

  test("authenticated user cannot poison another user's clientId mutation watermark", async () => {
    const server = createSyncServer(sync, {
      backend: memorySyncBackend(),
      authenticate: (_req, token) => {
        if (token === "alice-tok") return { actor: "alice" };
        if (token === "bob-tok") return { actor: "bob" };
        return null;
      },
    });
    try {
      const pushAs = (token: string, body: any) =>
        server.fetch(
          new Request("http://localhost/sync/push", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
            body: JSON.stringify(body),
          }),
        );

      // Alice pushes mutation #1 with clientId "cl_alice"
      const r1 = await pushAs("alice-tok", {
        protocolVersion: 1,
        schemaHash: sync.schemaHash,
        clientGroupId: "cg_alice",
        clientId: "cl_alice",
        mutations: [{ id: 1, name: "writeNote", input: { id: "n1", owner: "alice", body: "v1" }, timestamp: 1 }],
      });
      expect(r1.status).toBe(200);

      // Attacker Bob attempts to spoof Alice's clientId with huge mutation id 999_999_999
      await pushAs("bob-tok", {
        protocolVersion: 1,
        schemaHash: sync.schemaHash,
        clientGroupId: "cg_alice",
        clientId: "cl_alice",
        mutations: [{ id: 999_999_999, name: "writeNote", input: { id: "n_bad", owner: "bob", body: "poison" }, timestamp: 2 }],
      });

      // Alice's real mutation #2 MUST still execute and update n1 (not be silently skipped as id <= lastMutationId!)
      const r2 = await pushAs("alice-tok", {
        protocolVersion: 1,
        schemaHash: sync.schemaHash,
        clientGroupId: "cg_alice",
        clientId: "cl_alice",
        mutations: [{ id: 2, name: "writeNote", input: { id: "n1", owner: "alice", body: "v2" }, timestamp: 3 }],
      });
      expect(r2.status).toBe(200);
      expect(server.data.notes?.find((n: any) => n.id === "n1")?.body).toBe("v2");
    } finally {
      server.stop();
    }
  });

  test("authenticated user cannot spoof or delete another user's presence clientId", async () => {
    const server = createSyncServer(sync, {
      backend: memorySyncBackend(),
      authenticate: (_req, token) => {
        if (token === "alice-tok") return { actor: "alice" };
        if (token === "bob-tok") return { actor: "bob" };
        return null;
      },
    });
    try {
      const postAlice = await server.fetch(
        new Request("http://localhost/sync/presence", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer alice-tok" },
          body: JSON.stringify({ clientId: "cl_alice", seq: 1, scopes: { room: "r1" }, state: { name: "Alice" } }),
        }),
      );
      expect(postAlice.status).toBe(200);

      // Bob tries to delete Alice's presence using Alice's clientId
      const delByBob = await server.fetch(
        new Request(`http://localhost/sync/presence?clientId=cl_alice&scopes=${encodeURIComponent(JSON.stringify({ room: "r1" }))}`, {
          method: "DELETE",
          headers: { authorization: "Bearer bob-tok" },
        }),
      );
      expect(delByBob.status).toBe(403);
    } finally {
      server.stop();
    }
  });

  test("async authenticate on WebSocket /sync/live does not fail with 4401 when auth and join arrive back-to-back", async () => {
    const server = createSyncServer(sync, {
      backend: memorySyncBackend(),
      authenticate: async (_req, token) => {
        await Bun.sleep(25);
        return token === "valid-async-token" ? { actor: "alice" } : null;
      },
    });
    const http = Bun.serve({ port: 0, fetch: (req, srv) => server.fetch(req, srv), websocket: server.websocket });
    const events: any[] = [];
    const snapshotReceived = Promise.withResolvers<void>();
    const transport = new SyncTransport((ev) => {
      events.push(ev);
      if (ev.type === "presence:snapshot") snapshotReceived.resolve();
    });
    try {
      transport.handle({ type: "auth", credentials: { token: "valid-async-token" } });
      transport.handle({
        type: "configure",
        url: `${http.url}sync`,
        schemaHash: sync.schemaHash,
        clientGroupId: "cg_async",
        clientId: "cl_async",
        cookie: null,
        scopes: { room: "r1" },
        hasPresence: true,
      });
      await Promise.race([
        snapshotReceived.promise,
        Bun.sleep(600).then(() => {
          throw new Error(`Timed out waiting for WS presence:snapshot; events=${JSON.stringify(events)}`);
        }),
      ]);
      expect(events.some((e) => e.type === "status" && e.authRequired === true)).toBe(false);
    } finally {
      transport.close();
      http.stop(true);
      server.stop();
    }
  });

  test("malformed /sync/presence JSON returns 400 and oversized /sync/push batch is rejected", async () => {
    const server = createSyncServer(sync, { backend: memorySyncBackend() });
    try {
      const badJson = await server.fetch(
        new Request("http://localhost/sync/presence", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{not-json",
        }),
      );
      expect(badJson.status).toBe(400);

      const badQuery = await server.fetch(new Request("http://localhost/sync/presence?clientId=c1&scopes=%7Bbad", { method: "DELETE" }));
      expect(badQuery.status).toBe(400);

      const hugeMutations = Array.from({ length: 2_000 }, (_, i) => ({
        id: i + 1,
        name: "writeNote",
        input: { id: `n${i}`, owner: "a", body: "x" },
        timestamp: i,
      }));
      const bigPush = await server.fetch(
        new Request("http://localhost/sync/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 1,
            schemaHash: sync.schemaHash,
            clientGroupId: "cg_big",
            clientId: "cl_big",
            mutations: hugeMutations,
          }),
        }),
      );
      expect([400, 413]).toContain(bigPush.status);
    } finally {
      server.stop();
    }
  });
});

describe("Recording permissions & signOut cleanup", () => {
  test.if(process.platform !== "win32")("startRecording creates recording.jsonl with 0600 permissions", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-rec-perm-"));
    const path = join(dir, "recording.jsonl");
    try {
      const rec = startRecording(path, undefined, () => ({ state: {} }));
      rec.close();
      expect(statSync(path).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("sync.signOut() removes local recording.jsonl so signed-out user data does not linger on disk", () => {
    const appId = `com.doomed.test.signout.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
    const appDir = dataDirectory(appId);
    const sync = defineSync({
      collections: { secrets: collection("secrets", { secret: text() }) },
      mutators: {},
    });
    const Auth = feature("auth", {
      sync,
      state: { secretNote: text("") },
      actions: {
        setSecret: { input: { v: text() }, run: (s, { v }) => { s.secretNote = v; } },
        logout: { run: (_s, _i, { sync: s }) => s.signOut() },
      },
      view: (_s, a) => (
        <Press label="Sign Out" onPress={() => { a.setSecret({ v: "SENSITIVE_TOKEN_123" }); a.logout(); }} />
      ),
    });
    const def = app({ title: "SignOut", sync, features: [Auth], view: () => <Auth /> });
    let stop: (() => void) | undefined;
    try {
      let onEvent: ((ev: any) => void) | undefined;
      let drawn: any[] = [];
      stop = startApp(
        def,
        { id: appId, version: 1 },
        {
          window: {
            width: 300,
            height: 200,
            draw: (shapes) => void (drawn = shapes),
            setTitle() {},
            copy() {},
            onEvent: (fn) => void (onEvent = fn),
          },
          sync: {
            send() {},
            onEvent() {},
          },
          state: {},
        },
        false,
      );
      const recFile = recordingPath(appId);
      const btn = drawn.find((s) => "text" in s && s.text === "Sign Out")!;
      expect(btn).toBeDefined();
      onEvent!({ type: "down", x: btn.x + 2, y: btn.y + 2, clicks: 1, shift: false });
      onEvent!({ type: "up", x: btn.x + 2, y: btn.y + 2 });

      // After signOut(), recording.jsonl must either be removed or contain no prior sensitive user entries!
      if (existsSync(recFile)) {
        expect(readFileSync(recFile, "utf8")).not.toContain("SENSITIVE_TOKEN_123");
      }
    } finally {
      stop?.();
      rmSync(appDir, { recursive: true, force: true });
    }
  });
});
