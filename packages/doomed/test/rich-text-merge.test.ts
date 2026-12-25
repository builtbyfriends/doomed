import { describe, expect, test } from "bun:test";
import { collection, compactRichText, defineSync, list, mergeRichText, record, richText, richTextDelete, richTextFrom, richTextInsert, text, type RichTextDoc } from "../src";
import { mergeRichTextShape } from "@doomed/protocol/fields";
import { memorySyncBackend, createSyncServer } from "@doomed/sync/server";
import { SyncStore } from "@doomed/sync/store";

const both = (a: RichTextDoc, b: RichTextDoc): string => {
  const merged = mergeRichText(a, b);
  expect(mergeRichText(b, a).text).toBe(merged.text);
  expect(mergeRichText(merged, a).text).toBe(merged.text);
  expect(mergeRichText(merged, b).text).toBe(merged.text);
  return merged.text;
};

describe("compactRichText", () => {
  const hello = richTextInsert(richTextFrom("hell"), "ann", 4, "o");

  test("replaces the text that it folded", () => {
    const compacted = compactRichText(hello);
    expect(compacted.ops).toEqual([]);
    expect(both(hello, compacted)).toBe("hello");
    expect(mergeRichText(hello, compacted).ops).toEqual([]);
    expect(both(richTextFrom("hell"), compacted)).toBe("hello");
  });

  test("keeps the edits made after it, and those made at the same time on top of the same text", () => {
    const after = richTextInsert(compactRichText(hello), "ann", 5, "!");
    expect(both(hello, after)).toBe("hello!");
    const merged = mergeRichText(richTextInsert(hello, "bob", 0, "> "), after);
    expect(merged.text).toBe("> hello!");
    expect(merged.ops).toHaveLength(2);
    expect(both(compactRichText(merged), after)).toBe("> hello!");
  });

  test("keeps an edit from someone who hadn't seen all of the folded text, as long as a copy has the history", () => {
    const start = richTextFrom("hell");
    const late = richTextInsert(start, "bob", 0, "> ");
    const compacted = compactRichText(hello);
    expect(both(mergeRichText(hello, late), compacted)).toBe("> hello");
    // Nobody has the history here. The text still isn't repeated, and nobody's edit goes away.
    expect(both(late, compacted)).toBe("> hello");
  });

  test("copies agree in every order of merging, compacted or not", () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % below;
    for (let round = 0; round < 300; round++) {
      // Each keeps all history in `full`, and compacts now and then in `docs`, after everyone synced.
      let docs = Array.from({ length: 3 }, () => richTextFrom("start"));
      let full = [...docs];
      for (let step = 0; step < 4; step++) {
        const edit = (doc: RichTextDoc, agent: string, at: number, isDelete: boolean) =>
          isDelete ? richTextDelete(doc, agent, at, 2) : richTextInsert(doc, agent, at, agent.toUpperCase() + step);
        for (let who = 0; who < 3; who++) {
          const at = random(docs[who]!.text.length + 1);
          const isDelete = random(3) === 0;
          docs[who] = edit(docs[who]!, "abc"[who]!, at, isDelete);
          full[who] = edit(full[who]!, "abc"[who]!, at, isDelete);
        }
        const [x, y, z] = docs as [RichTextDoc, RichTextDoc, RichTextDoc];
        const merged = mergeRichText(mergeRichText(x, y), z);
        for (const other of [mergeRichText(x, mergeRichText(y, z)), mergeRichText(mergeRichText(z, x), y)]) expect(other.text).toBe(merged.text);
        const whole = full.reduce(mergeRichText);
        expect(merged.text).toBe(whole.text);
        docs = docs.map(() => merged);
        full = full.map(() => whole);
        // One of them compacts. The others still have the history.
        docs[random(3)] = compactRichText(merged);
      }
    }
  });

  test("stays compacted in the store and on the server", () => {
    const schema = defineSync({
      collections: { notes: collection("notes", { body: richText() }) },
      mutators: { save: { input: { id: text(), body: richText() }, run: (tx, note) => void tx.notes.put(note) } },
    });
    const server = createSyncServer(schema, { backend: memorySyncBackend({ seed: { notes: [{ id: "n1", body: hello }] } }) });
    const store = new SyncStore(schema);
    const ask = { protocolVersion: 1, schemaHash: schema.schemaHash, clientGroupId: store.clientGroupId, clientId: store.clientId, scopes: null };
    store.applyPullResponse(server.pull({ ...ask, cookie: null }), 1);
    store.enqueue("save", { id: "n1", body: compactRichText(hello) }, 2);
    expect(store.collectionsView().notes.get("n1")!.body.text).toBe("hello");
    server.push({ ...ask, mutations: store.pendingMutations() });
    expect(server.data.notes![0]!.body).toEqual(compactRichText(hello));
  });
});

describe("rich text in lists", () => {
  const doc = (text: string) => richTextFrom(text);
  const texts = (items: any[]) => items.map((item) => (item.body ?? item).text);

  test("removing a record keeps the text of the next one", () => {
    for (const fields of [{ id: text(), body: richText() }, { body: richText() }]) {
      const [a, b] = [{ id: "a", body: doc("AAA") }, { id: "b", body: doc("BBB") }].map((item) => ("id" in fields ? item : { body: item.body }));
      const shape = { items: list(record(fields as any)) };
      expect(texts(mergeRichTextShape(shape, { items: [a, b] }, { items: [b] }).items)).toEqual(["BBB"]);
      expect(texts(mergeRichTextShape(shape, { items: [a, b] }, { items: [b, a] }).items)).toEqual(["BBB", "AAA"]);
      expect(texts(mergeRichTextShape(shape, { items: [b] }, { items: [a, b] }).items)).toEqual(["AAA", "BBB"]);
    }
  });

  test("still merges what two people typed in one item, also after it moved", () => {
    const start = doc("text");
    const ann = richTextInsert(start, "ann", 0, "1 ");
    const bob = richTextInsert(start, "bob", 4, " 2");
    const items = list(richText());
    expect(texts(mergeRichTextShape({ items }, { items: [doc("AAA"), ann] }, { items: [bob] }).items)).toEqual(["1 text 2"]);
    const [one, two] = [richTextInsert(doc(""), "ann", 0, "x"), richTextInsert(doc(""), "bob", 0, "y")];
    expect(texts(mergeRichTextShape({ items }, { items: [one] }, { items: [two] }).items)).toEqual(["xy"]);
  });
});
