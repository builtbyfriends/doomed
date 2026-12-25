// @experiment-exempt: moved out of index.ts to fix sync between tabs
// Sync in a browser: keeps the changes, talks to the server from one tab, and tells the other tabs of the app.
import type { SyncConfig } from "@doomed/protocol/config";
import type { PersistedSyncData } from "@doomed/protocol/sync";
import { randomDeviceId } from "@doomed/sync/schema";
import type { SyncStorage } from "@doomed/sync/storage";
import { WebAuthStorage, WebTabCoordinator, type TabMessage } from "@doomed/sync/storage/idb";
import { SyncTransport } from "@doomed/sync/transport";
import type { Engine, Entry, Outcome } from "@doomed/ui/engine";
import type { SyncCommand, SyncEvent } from "@doomed/window/messages";

export type EntryInput = Entry extends infer T ? (T extends Entry ? Omit<T, "at" | "seed"> : never) : never;

export interface WebSyncOptions {
  /** All tabs with the same key share their data. */
  appKey: string;
  url: string | undefined;
  config?: SyncConfig;
  storage: SyncStorage;
  /** A new one after each hot swap. */
  engine(): Engine;
  apply(entry: EntryInput): void;
  /** Another tab changed the data. */
  onChange(): void;
}

export interface WebSync {
  /** Saves and sends what an action, or an answer of the server, changed. */
  handleOutcome(outcome: Outcome): void;
  /** Starts to work with the other tabs. One of them has the connection. */
  start(): void;
  /** Tells the server about another schema or scope. */
  reconfigure(): void;
  /** Only does something in the tab with the connection. */
  send(command: SyncCommand): void;
  close(): void;
}

/**
 * The saved data as a new client. Each tab is one, because the server counts the mutations of each client.
 * The first number is random, because the mutations of all tabs are in one outbox.
 */
export function asNewClient(data: PersistedSyncData): PersistedSyncData {
  const start = crypto.getRandomValues(new Uint32Array(1))[0]! * 2 ** 20;
  return { ...data, clientId: randomDeviceId("cl"), nextMutationId: start + 1 };
}

export function createWebSync({ appKey, url, config, storage, engine, apply, onChange }: WebSyncOptions): WebSync {
  const authStorage = new WebAuthStorage(appKey);
  let transport: SyncTransport | undefined;
  let tabs: WebTabCoordinator | undefined;
  let isClosed = false;
  /** Tabs that are open, or were a moment ago. They handle the rejections of their own mutations. */
  const otherClients = new Set<string>();

  function push(): void {
    const store = engine().syncStore;
    if (!store || !transport) return;
    const pending = store.pendingMutations();
    if (pending.length === 0) return;
    store.markInFlight(pending.map((m) => m.id));
    transport.handle({
      type: "push",
      mutations: pending.map(({ id, clientId, name, input, timestamp }) => ({ id, clientId, name, input, timestamp })),
      cookie: store.cookie,
      scopes: store.scopes,
    });
  }

  function configure(): void {
    const { syncStore: store, syncSchema: schema, presenceStore } = engine();
    if (!store || !schema || !url || !tabs?.isLeader) return;
    transport ??= new SyncTransport(handleEvent, authStorage);
    const presence = presenceStore?.localPayload();
    transport.handle({
      type: "configure",
      url,
      schemaHash: store.schema.schemaHash,
      clientGroupId: store.clientGroupId,
      clientId: store.clientId,
      clientIds: [...new Set(store.outbox.map((m) => m.clientId))],
      cookie: store.cookie,
      scopes: store.scopes,
      presence: presence ? { cursor: presence.cursor, state: presence.state } : undefined,
      authRefreshPath: config?.auth?.refreshPath,
      hasPresence: Boolean(schema.presence.cursors) || Object.keys(schema.presence.state).length > 0,
      reconcile: store.buildRbsrMessage(),
    });
    push();
  }

  function handleOutcome({ entry, syncEffect: eff }: Outcome): void {
    const store = engine().syncStore;
    if (!store) return;
    const { clientGroupId } = store;

    // Sign-out is first, because the rest is of whoever signed in next.
    if (eff.signedOut) {
      storage.clearSyncData(clientGroupId);
      authStorage.save(null);
      transport?.handle({ type: "auth", credentials: null, clientGroupId });
      tabs?.broadcast({ type: "signOut", clientGroupId });
    }
    if (eff.authChanged) {
      authStorage.save(eff.authChanged);
      transport?.handle({ type: "auth", credentials: eff.authChanged });
      tabs?.broadcast({ type: "signIn", credentials: eff.authChanged });
    }

    for (const { kind, mutation } of eff.enqueued) {
      if (kind === "enqueued") storage.enqueueMutation(mutation, store.nextMutationId);
      else storage.replaceMutation(mutation);
      tabs?.broadcast({ type: "enqueued", mutation, clientGroupId });
    }
    if (eff.enqueued.length > 0) {
      if (transport) push();
      // The tab with the connection sends them, so they can't change anymore.
      else if (tabs) store.markInFlight(eff.enqueued.map(({ mutation }) => mutation.id));
    }

    if (eff.pullCommit) {
      storage.commitPull({ ...eff.pullCommit, schemaHash: store.schema.schemaHash });
      const { nextReconcile } = eff.pullCommit;
      if (nextReconcile) transport?.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: nextReconcile });
    } else if (entry.type === "sync:pushed") {
      const rejectedIds = entry.response.results.filter((r) => r.status === "rejected").map((r) => r.id);
      if (rejectedIds.length > 0) storage.recordRejections(store.rejections.filter((r) => rejectedIds.includes(r.mutationId)), rejectedIds);
    }
    for (const id of eff.dismissedRejections) storage.dismissRejection(id);

    if (eff.scopesChanged) transport?.handle({ type: "scopes", scopes: eff.scopesChanged.scopes, cookie: store.cookie, reconcile: store.buildRbsrMessage() });
    if (eff.pullRequested) transport?.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: store.buildRbsrMessage() });
    if (eff.retryRequested) transport?.handle({ type: "retry" });
    if (eff.presenceChanged) {
      const { seq, cursor, state } = eff.presenceChanged;
      transport?.handle({ type: "presence", seq, cursor, state });
    }
  }

  function handleEvent(event: SyncEvent): void {
    const store = engine().syncStore;
    if (isClosed || !store) return;
    const { clientGroupId } = store;
    if ("clientGroupId" in event && event.clientGroupId !== clientGroupId) return;
    switch (event.type) {
      case "pushed": {
        const { response, clientId = store.clientId } = event;
        apply({ type: "sync:pushed", response, clientId, quiet: otherClients.has(clientId) });
        tabs?.broadcast({ type: "pushed", response, clientGroupId, clientId });
        return;
      }
      case "pulled":
        apply({ type: "sync:pulled", response: event.response });
        tabs?.broadcast({ type: "pulled", response: event.response, clientGroupId });
        return;
      case "status":
        apply({ type: "sync:status", online: event.online, syncing: event.syncing, authRequired: event.authRequired, error: event.error });
        return;
      case "presence:snapshot":
        apply({ type: "presence:snapshot", peers: event.peers });
        return;
      case "presence:update": {
        const { clientId, seq, cursor, state, updatedAt } = event;
        apply({ type: "presence:update", clientId, seq, cursor, state, updatedAt });
        tabs?.broadcast({ type: "presence", clientId, seq, cursor, state, updatedAt });
        return;
      }
      case "presence:leave":
        apply({ type: "presence:leave", clientId: event.clientId });
        return;
    }
  }

  function handleTabMessage(message: TabMessage): void {
    const { syncStore: store, presenceStore } = engine();
    if (isClosed || !store) return;
    switch (message.type) {
      case "signOut":
        if (message.clientGroupId === store.clientGroupId) return;
        store.clearAll(message.clientGroupId);
        presenceStore?.clearPeers();
        storage.clearSyncData(message.clientGroupId);
        transport?.handle({ type: "auth", credentials: null, clientGroupId: message.clientGroupId });
        onChange();
        return;
      case "signIn":
        transport?.handle({ type: "auth", credentials: message.credentials });
        apply({ type: "sync:status", authRequired: false });
        return;
      case "presence": {
        const { clientId, seq, cursor, state, updatedAt } = message;
        apply({ type: "presence:update", clientId, seq, cursor, state, updatedAt });
        return;
      }
    }
    // Sent before that tab heard of a sign-out.
    if (message.clientGroupId !== store.clientGroupId) return;
    switch (message.type) {
      case "enqueued":
        otherClients.add(message.mutation.clientId);
        store.adoptExternalMutation(message.mutation);
        onChange();
        push();
        return;
      case "pushed":
        apply({ type: "sync:pushed", response: message.response, clientId: message.clientId, quiet: message.clientId !== store.clientId });
        return;
      case "pulled":
        apply({ type: "sync:pulled", response: message.response });
        return;
    }
  }

  return {
    handleOutcome,
    start() {
      if (!engine().syncStore || !url || tabs || isClosed) return;
      tabs = new WebTabCoordinator(
        appKey,
        (isLeader) => {
          if (isClosed) return;
          if (isLeader) return configure();
          transport?.close();
          transport = undefined;
        },
        handleTabMessage,
      );
      // It can lead at once, before there is a `tabs`.
      if (tabs.isLeader) configure();
    },
    reconfigure: configure,
    send: (command) => transport?.handle(command),
    close() {
      isClosed = true;
      transport?.close();
      tabs?.close();
      storage.close();
    },
  };
}
