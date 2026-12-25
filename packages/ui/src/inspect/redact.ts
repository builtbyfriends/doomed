// @experiment-exempt: bug fix, keeps private data out of recordings that are uploaded after a crash
// What a recording keeps out: `secret()` fields, and the content of synced rows, because a crash report sends it on.
import { hash, randomBytes } from "node:crypto";
import type { Field, Shape } from "@doomed/protocol/fields";
import { isRichTextDoc, richTextFrom } from "@doomed/protocol/richtext";
import type { MutationRejection, PatchOp, PeerPresence, PullResponse } from "@doomed/protocol/sync";
import { hasSecret, redactEntry, REDACTED, redactShapeValues, type Engine, type Entry, type Snapshot } from "../engine";

type IsId = (text: string) => boolean;

/**
 * Synced rows keep their ids, flags, choices and the sign of numbers, so that a replay still finds its rows. Each text
 * becomes a mark that is the same for the same text, but only within one run of the app.
 */
export function redactorFor(engine: Engine): { entry(entry: Entry): Entry; snapshot(snapshot: Snapshot): Snapshot } {
  const { app, syncSchema: schema } = engine;
  const key = randomBytes(32).toString("hex");
  const markOf = (text: string) => `[redacted ${hash("sha256", key + text, "hex").slice(0, 8)}]`;
  const shapeOfState = (target: string): Shape | undefined => {
    const name = app.features.some(({ feature }) => feature === target) ? target : target.split(":", 1)[0];
    return app.features.find(({ feature }) => feature === name)?.definition.state;
  };

  /** For a value that isn't what its field says, such as one from another version. */
  function hideAny(value: any, isId: IsId): any {
    if (typeof value === "string") return value === "" || isId(value) ? value : markOf(value);
    if (typeof value === "number") return Math.sign(value);
    if (Array.isArray(value)) return value.map((item) => hideAny(item, isId));
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [hideAny(name, isId), hideAny(item, isId)]));
  }

  function hide(field: Field<any>, value: any, isId: IsId): any {
    if (value === null || value === undefined) return value;
    if (field.secure) return value && REDACTED;
    switch (field.kind) {
      case "choice":
        return field.options!.includes(value) ? value : hideAny(value, isId);
      case "optional":
        return hide(field.of, value, isId);
      case "list":
        return Array.isArray(value) ? value.map((item) => hide(field.of, item, isId)) : hideAny(value, isId);
      case "map":
        if (typeof value !== "object") return hideAny(value, isId);
        return Object.fromEntries(Object.entries(value).map(([name, item]) => [hideAny(name, isId), hide(field.of, item, isId)]));
      case "record":
        return hideShape(field.of, value, isId);
      case "richtext":
        return isRichTextDoc(value) ? richTextFrom(value.text && markOf(value.text)) : hideAny(value, isId);
      default:
        return hideAny(value, isId);
    }
  }

  function hideShape(shape: Shape | undefined, value: any, isId: IsId): any {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return hideAny(value, isId);
    const fields = Object.entries(shape ?? {});
    // A name that isn't declared has no use in a replay.
    return Object.fromEntries(
      Object.entries(value).flatMap(([name, item]) => {
        const field = shape?.[name] ?? fields.find(([, { was }]) => was?.includes(name))?.[1];
        return field ? [[name, hide(field, item, isId)]] : [];
      }),
    );
  }

  const collectionOf = (name: string): Shape | undefined =>
    (schema?.collections[name] ?? Object.values<any>(schema?.collections ?? {}).find((one) => one.collection === name || one.was?.includes(name)))?.fields;
  const hideRow = (collection: string, row: Record<string, any>, isId: IsId) => ({
    ...hideShape(collectionOf(collection), row, isId),
    ...("id" in row && { id: row.id }),
  });
  const hideCall = <T extends { name: string; input?: any }>(call: T, isId: IsId): T => ({
    ...call,
    input: call.input && hideShape(schema?.mutators[call.name]?.input, call.input, isId),
  });
  const hideRejection = (rejection: MutationRejection, isId: IsId) => ({ ...hideCall(rejection, isId), error: REDACTED });
  const hidePeer = (peer: PeerPresence): PeerPresence => ({
    ...peer,
    cursor: null,
    state: hideShape(schema?.presence.state, peer.state, () => false),
  });

  const views = Object.values(engine.syncStore?.collectionsView() ?? {}) as { has(id: string): boolean }[];
  const isKnownRow: IsId = (text) => views.some((view) => view.has(text));

  function hidePull(response: PullResponse): PullResponse {
    const added = new Set(response.patch.flatMap((op) => (op.op === "put" ? [op.value.id] : [])));
    const isId: IsId = (text) => added.has(text) || isKnownRow(text);
    const patch = response.patch.map((op): PatchOp => {
      if (op.op === "put") return { ...op, value: hideRow(op.collection, op.value, isId) };
      if (op.op === "patch") return { ...op, fields: hideRow(op.collection, op.fields, isId) };
      return op;
    });
    return { ...response, patch };
  }

  /** What an interaction gets has no declared fields. */
  const hideAllText = (value: any): any => {
    if (typeof value === "string") return value && REDACTED;
    if (typeof value !== "object" || value === null) return value;
    if (Array.isArray(value)) return value.map(hideAllText);
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, hideAllText(item)]));
  };

  return {
    entry(entry) {
      switch (entry.type) {
        case "widget":
          return hasSecret(engine.interactionShape(entry.id)) ? { ...entry, input: hideAllText(entry.input) } : entry;
        case "sync:pulled":
          return { ...entry, response: hidePull(entry.response) };
        case "sync:pushed": {
          const { results, pull } = entry.response;
          return {
            ...entry,
            response: {
              ...entry.response,
              results: results.map((result) => (result.status === "rejected" ? { ...result, error: REDACTED } : result)),
              ...(pull && { pull: hidePull(pull) }),
            },
          };
        }
        case "presence:snapshot":
          return { ...entry, peers: entry.peers.map(hidePeer) };
        case "presence:update":
          return { ...entry, cursor: entry.cursor && null, state: entry.state && hideShape(schema?.presence.state, entry.state, () => false) };
        default:
          return redactEntry(app, entry);
      }
    },

    snapshot({ state, scoped, widgets, pendingReverts, sync, presence }) {
      const redactAll = (all: Record<string, any>, shapeOf: (name: string) => Shape | undefined) =>
        Object.fromEntries(Object.entries(all).map(([name, value]) => [name, redactShapeValues(shapeOf(name), value)]));
      const ids = new Set(Object.values(sync?.confirmed ?? {}).flatMap((rows) => rows.map(({ id }) => id)));
      const isId: IsId = (text) => ids.has(text);
      const hideHistory = (stack: NonNullable<Snapshot["sync"]>["undoStack"]) =>
        stack?.map((one) => ({ ...one, steps: one.steps.map((step) => hideCall(step, isId)) }));
      return {
        state: redactAll(state, shapeOfState),
        ...(scoped && { scoped: redactAll(scoped, shapeOfState) }),
        ...(widgets && { widgets: redactAll(widgets, (id) => engine.interactionShape(id)) }),
        ...(pendingReverts && {
          pendingReverts: pendingReverts.map((one) => ({ ...one, patch: redactShapeValues(shapeOfState(one.target), one.patch) })),
        }),
        ...(sync && {
          sync: {
            ...sync,
            confirmed: Object.fromEntries(Object.entries(sync.confirmed).map(([name, rows]) => [name, rows.map((row) => hideRow(name, row, isId))])),
            outbox: sync.outbox.map((one) => ({ ...hideCall(one, isId), lastError: one.lastError && REDACTED })),
            rejections: sync.rejections.map((one) => hideRejection(one, isId)),
            undoStack: hideHistory(sync.undoStack),
            redoStack: hideHistory(sync.redoStack),
          },
        }),
        ...(presence && { presence: { ...presence, self: hidePeer(presence.self), peers: presence.peers.map(hidePeer) } }),
      };
    },
  };
}
