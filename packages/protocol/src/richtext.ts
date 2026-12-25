// Zero-dependency Eg-walker + FugueMax collaborative rich-text CRDT (runs identically on Desktop, Web, and Server).
//
// Architecture:
// - Stores only a materialized plain `text` snapshot + compact raw causal edit log (`pos` in user coordinates, zero
//   stored CRDT origins or eternal tombstones).
// - Sequential single-user edits splice `text` in O(1) without constructing any CRDT state.
// - Concurrent merges reconstruct an ephemeral FugueMax tree over the causal DAG using Eg-walker prepare-version
//   retreat/advance, materialize the exact convergent `text` with maximal non-interleaving, and discard the tree.

export type RichTextId = readonly [agent: string, seq: number];

export interface RichTextOp {
  readonly id: RichTextId;
  readonly parents: readonly RichTextId[];
  readonly kind: "ins" | "del";
  /** UTF-16 code-unit offset in the document version defined by `parents`. */
  readonly pos: number;
  /** Inserted substring (present when `kind === "ins"`). */
  readonly text?: string;
  /** Deleted length in UTF-16 code units (present when `kind === "del"`). */
  readonly len?: number;
}

/** The text and history that `compactRichText` folded into one snapshot. */
export interface RichTextBase {
  readonly text: string;
  /** The highest folded `seq` of each agent, sorted by agent. */
  readonly version: readonly RichTextId[];
  /** The tips of the folded history. An edit made on top of the snapshot has these as parents. */
  readonly frontier: readonly RichTextId[];
}

export interface RichTextDoc {
  /** Materialized plain text snapshot for O(1) rendering in `<Text>` and `<Input>`. */
  readonly text: string;
  /** Present after `compactRichText`. `ops` then has only the edits made since. */
  readonly base?: RichTextBase;
  /** Compact causal edit DAG (raw user-space `pos` edits, zero persisted CRDT tombstones). */
  readonly ops: readonly RichTextOp[];
  /** Minimal causal frontier (tips of the DAG with no children), canonically sorted. */
  readonly frontier: readonly RichTextId[];
}

const idKey = (id: RichTextId): string => `${id[0]}\0${id[1]}`;

function compareId(a: RichTextId, b: RichTextId): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  return a[1] - b[1];
}

function sortIds(ids: readonly RichTextId[]): RichTextId[] {
  if (ids.length <= 1) return ids.map((id) => [id[0], id[1]] as const);
  return [...ids].map((id) => [id[0], id[1]] as const).sort(compareId);
}

function isRichTextId(v: unknown): v is RichTextId {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === "string" && typeof v[1] === "number" && Number.isInteger(v[1]) && v[1] >= 0;
}

function isRichTextBase(v: unknown): v is RichTextBase {
  if (typeof v !== "object" || v === null) return false;
  const { text, version, frontier } = v as Record<string, unknown>;
  return typeof text === "string" && Array.isArray(version) && version.every(isRichTextId) && Array.isArray(frontier) && frontier.every(isRichTextId);
}

/** Structural runtime validator for `richText()` schema fields. */
export function isRichTextDoc(value: unknown): value is RichTextDoc {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const doc = value as Record<string, unknown>;
  if (typeof doc.text !== "string" || !Array.isArray(doc.ops) || !Array.isArray(doc.frontier)) return false;
  if (doc.base !== undefined && !isRichTextBase(doc.base)) return false;
  for (const id of doc.frontier) {
    if (!isRichTextId(id)) return false;
  }
  for (const op of doc.ops) {
    if (typeof op !== "object" || op === null || Array.isArray(op)) return false;
    const o = op as Record<string, unknown>;
    if (!isRichTextId(o.id) || !Array.isArray(o.parents)) return false;
    for (const p of o.parents) if (!isRichTextId(p)) return false;
    if (typeof o.pos !== "number" || !Number.isInteger(o.pos) || o.pos < 0) return false;
    if (o.kind === "ins") {
      if (typeof o.text !== "string") return false;
    } else if (o.kind === "del") {
      if (typeof o.len !== "number" || !Number.isInteger(o.len) || o.len < 0) return false;
    } else {
      return false;
    }
  }
  return true;
}

/** Creates a `RichTextDoc` initialized with optional plain text. */
export function richTextFrom(initial = "", agent = "_init"): RichTextDoc {
  if (!initial) return { text: "", ops: [], frontier: [] };
  const id: RichTextId = [agent || "_init", 1];
  return {
    text: initial,
    ops: [{ id, parents: [], kind: "ins", pos: 0, text: initial }],
    frontier: [id],
  };
}

function nextSeqFor(doc: RichTextDoc, agent: string): number {
  let max = doc.base?.version.find(([known]) => known === agent)?.[1] ?? 0;
  for (const op of doc.ops) {
    if (op.id[0] === agent && op.id[1] > max) max = op.id[1];
  }
  return max + 1;
}

/** Inserts `text` at `pos` in O(1) string time (no CRDT tree constructed). */
export function richTextInsert(doc: RichTextDoc, agent: string, pos: number, text: string): RichTextDoc {
  if (!text) return doc;
  const actor = agent || "local";
  const clamped = Math.max(0, Math.min(doc.text.length, Math.floor(pos)));
  const id: RichTextId = [actor, nextSeqFor(doc, actor)];
  const op: RichTextOp = {
    id,
    parents: sortIds(doc.frontier),
    kind: "ins",
    pos: clamped,
    text,
  };
  return {
    ...doc,
    text: doc.text.slice(0, clamped) + text + doc.text.slice(clamped),
    ops: [...doc.ops, op],
    frontier: [id],
  };
}

/** Deletes `len` UTF-16 code units starting at `pos` in O(1) string time (no CRDT tree constructed). */
export function richTextDelete(doc: RichTextDoc, agent: string, pos: number, len: number): RichTextDoc {
  const clampedPos = Math.max(0, Math.min(doc.text.length, Math.floor(pos)));
  const clampedLen = Math.max(0, Math.min(doc.text.length - clampedPos, Math.floor(len)));
  if (clampedLen <= 0) return doc;
  const actor = agent || "local";
  const id: RichTextId = [actor, nextSeqFor(doc, actor)];
  const op: RichTextOp = {
    id,
    parents: sortIds(doc.frontier),
    kind: "del",
    pos: clampedPos,
    len: clampedLen,
  };
  return {
    ...doc,
    text: doc.text.slice(0, clampedPos) + doc.text.slice(clampedPos + clampedLen),
    ops: [...doc.ops, op],
    frontier: [id],
  };
}

/** Replaces `deleteLen` characters starting at `pos` with `insertText`. */
export function richTextSplice(doc: RichTextDoc, agent: string, pos: number, deleteLen: number, insertText = ""): RichTextDoc {
  let next = doc;
  if (deleteLen > 0) next = richTextDelete(next, agent, pos, deleteLen);
  if (insertText.length > 0) next = richTextInsert(next, agent, pos, insertText);
  return next;
}

/**
 * Computes a minimal common-prefix/suffix splice between `doc.text` and `nextText` so controlled inputs
 * (`<Input value={doc.text} onChange={(v) => ...} />`) produce clean causal rich-text edits.
 */
export function richTextDiff(doc: RichTextDoc, agent: string, nextText: string): RichTextDoc {
  const prev = doc.text;
  if (prev === nextText) return doc;
  const minLen = Math.min(prev.length, nextText.length);
  let prefix = 0;
  while (prefix < minLen && prev.charCodeAt(prefix) === nextText.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    prev.charCodeAt(prev.length - 1 - suffix) === nextText.charCodeAt(nextText.length - 1 - suffix)
  ) {
    suffix++;
  }
  const deleteLen = prev.length - prefix - suffix;
  const inserted = nextText.slice(prefix, nextText.length - suffix);
  return richTextSplice(doc, agent, prefix, deleteLen, inserted);
}

/**
 * Drops the edit history and keeps the text. The result replaces the history that it folded, so merging it with a copy
 * that still has that history doesn't repeat the text. Compact once all collaborating peers have synced.
 */
export function compactRichText(doc: RichTextDoc): RichTextDoc {
  if (doc.ops.length === 0) return doc;
  const frontier = sortIds(doc.frontier);
  return { text: doc.text, base: { text: doc.text, version: versionOf(doc), frontier }, ops: [], frontier };
}

/** How many edits two documents have in common. An agent can use the same number in two texts, so the edits themselves must match. */
export function sharedEdits(a: RichTextDoc, b: RichTextDoc): number {
  const keys = new Set(a.ops.map((op) => JSON.stringify([op.id, op.text ?? op.len])));
  let shared = a.text === b.text ? 1 : 0;
  for (const op of b.ops) if (keys.has(JSON.stringify([op.id, op.text ?? op.len]))) shared++;
  // A snapshot has only the numbers of its edits. Every text can start with "_init", so that says nothing.
  const foldedIn = (known: RichTextDoc, ids: Iterable<RichTextId>) => {
    const folded = foldedBy(known);
    for (const id of ids) if (id[0] !== "_init" && isFolded(folded, id)) shared++;
  };
  if (a.base) foldedIn(a, b.ops.map(({ id }) => id));
  if (b.base) foldedIn(b, a.ops.map(({ id }) => id));
  if (a.base && b.base) foldedIn(a, b.base.version);
  return shared;
}

/** The highest `seq` that a document knows of each agent, sorted by agent. */
function versionOf(...docs: RichTextDoc[]): RichTextId[] {
  const seqs = new Map<string, number>();
  for (const { base, ops } of docs) {
    for (const [agent, seq] of [...(base?.version ?? []), ...ops.map(({ id }) => id)]) seqs.set(agent, Math.max(seq, seqs.get(agent) ?? 0));
  }
  return sortIds([...seqs]);
}

// ---- Ephemeral Eg-walker + FugueMax merge engine ----

interface FugueNode {
  readonly agent: string;
  readonly seq: number;
  readonly offset: number;
  readonly char: string;
  parent: FugueNode | null;
  readonly leftChildren: FugueNode[];
  readonly rightChildren: FugueNode[];
  /** True iff the creating op belongs to the current Eg-walker prepare-version. */
  inPrepare: boolean;
  /** Number of delete ops in the current prepare-version targeting this node. */
  prepareDelCount: number;
  /** Total number of delete ops across the merged DAG targeting this node. */
  effectDelCount: number;
}

function compareNode(a: FugueNode, b: FugueNode): number {
  if (a.agent !== b.agent) return a.agent < b.agent ? -1 : 1;
  if (a.seq !== b.seq) return a.seq - b.seq;
  return a.offset - b.offset;
}

function isAncestor(maybeAnc: FugueNode, node: FugueNode | null): boolean {
  let cur = node;
  while (cur !== null) {
    if (cur === maybeAnc) return true;
    cur = cur.parent;
  }
  return false;
}

function insertChildSorted(list: FugueNode[], child: FugueNode): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compareNode(list[mid]!, child) < 0) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, child);
}

function attachFugueNode(leftOrigin: FugueNode, rightOrigin: FugueNode | null, node: FugueNode): void {
  if (rightOrigin !== null && isAncestor(leftOrigin, rightOrigin)) {
    node.parent = rightOrigin;
    insertChildSorted(rightOrigin.leftChildren, node);
  } else {
    node.parent = leftOrigin;
    insertChildSorted(leftOrigin.rightChildren, node);
  }
}

/** Iterative in-order traversal with right-branch tail elimination (safe for arbitrarily long documents). */
function visitInOrder(root: FugueNode, fn: (node: FugueNode) => boolean | void): void {
  const nodeStack: FugueNode[] = [root];
  const phaseStack: number[] = [0];
  while (nodeStack.length > 0) {
    const top = nodeStack.length - 1;
    const node = nodeStack[top]!;
    if (phaseStack[top] === 0) {
      phaseStack[top] = 1;
      const left = node.leftChildren;
      for (let i = left.length - 1; i >= 0; i--) {
        nodeStack.push(left[i]!);
        phaseStack.push(0);
      }
    } else {
      nodeStack.pop();
      phaseStack.pop();
      if (fn(node) === false) return;
      const right = node.rightChildren;
      for (let i = right.length - 1; i >= 0; i--) {
        nodeStack.push(right[i]!);
        phaseStack.push(0);
      }
    }
  }
}

function findPrepareOrigins(root: FugueNode, targetPos: number): { leftOrigin: FugueNode; rightOrigin: FugueNode | null } {
  let leftOrigin: FugueNode = root;
  let rightOrigin: FugueNode | null = null;
  let foundLeft = targetPos === 0;
  let visibleCount = 0;

  visitInOrder(root, (node) => {
    if (node === root || !node.inPrepare) return;
    if (foundLeft) {
      rightOrigin = node;
      return false;
    }
    if (node.prepareDelCount === 0) {
      visibleCount++;
      leftOrigin = node;
      if (visibleCount === targetPos) foundLeft = true;
    }
  });
  return { leftOrigin, rightOrigin };
}

function findDeleteTargets(root: FugueNode, pos: number, len: number): FugueNode[] {
  const targets: FugueNode[] = [];
  if (len <= 0) return targets;
  let visibleIndex = 0;
  const endPos = pos + len;

  visitInOrder(root, (node) => {
    if (node === root || !node.inPrepare || node.prepareDelCount > 0) return;
    if (visibleIndex >= pos && visibleIndex < endPos) targets.push(node);
    visibleIndex++;
    if (visibleIndex >= endPos) return false;
  });
  return targets;
}

interface Knowledge {
  folded: Map<string, number>;
  ops: Set<string>;
}

const isFolded = (folded: Map<string, number>, [agent, seq]: RichTextId): boolean => seq <= (folded.get(agent) ?? 0);
const foldedBy = (doc: RichTextDoc): Map<string, number> => new Map(doc.base?.version);
const knowledgeOf = (doc: RichTextDoc): Knowledge => ({ folded: foldedBy(doc), ops: new Set(doc.ops.map(({ id }) => idKey(id))) });

/** Whether a document has every edit of another one, either as an edit or in its snapshot. */
function knowsAll(known: Knowledge, doc: RichTextDoc): boolean {
  const has = (id: RichTextId) => isFolded(known.folded, id) || known.ops.has(idKey(id));
  if (!doc.ops.every(({ id }) => has(id))) return false;
  return (doc.base?.version ?? []).every(([agent, seq]) => {
    // An agent numbers its edits without gaps, so the edits after the snapshot are the ones to look for.
    for (let at = seq; at > (known.folded.get(agent) ?? 0); at--) if (!known.ops.has(idKey([agent, at]))) return false;
    return true;
  });
}

/** Whether every edit was made on top of all of the snapshot, so that its positions can be read against the snapshot's text. */
function isOnTopOf(base: RichTextBase | undefined, ops: ReadonlyMap<string, RichTextOp>): boolean {
  if (!base) return true;
  const known = new Map<string, boolean>();
  const reaches = (start: RichTextOp): boolean => {
    const stack = [start];
    while (stack.length > 0) {
      const op = stack.at(-1)!;
      const key = idKey(op.id);
      if (known.has(key)) {
        stack.pop();
        continue;
      }
      const parents = op.parents.map((id) => ops.get(idKey(id))).filter((parent) => parent !== undefined);
      const open = parents.filter(({ id }) => !known.has(idKey(id)));
      if (open.length > 0) {
        stack.push(...open);
        continue;
      }
      const direct = new Set(op.parents.map(idKey));
      known.set(key, base.frontier.every((id) => direct.has(idKey(id))) || parents.some(({ id }) => known.get(idKey(id))));
      stack.pop();
    }
    return known.get(idKey(start.id))!;
  };
  for (const op of ops.values()) if (!reaches(op)) return false;
  return true;
}

/**
 * Merges two `RichTextDoc`s deterministically (commutative, associative, idempotent).
 * - Linear extensions short-circuit in O(|ops|) with zero CRDT construction.
 * - Concurrent branches run an ephemeral Eg-walker + FugueMax replay with maximal non-interleaving,
 *   then immediately discard the CRDT tree.
 * - A compacted document replaces the history that it folded. If the other one has an edit made without all of that
 *   history, the result keeps the full history instead.
 */
export function mergeRichText(a: RichTextDoc, b: RichTextDoc): RichTextDoc {
  if (a === b) return a;
  if (a.ops.length === 0 && !a.base) return b;
  if (b.ops.length === 0 && !b.base) return a;

  const inA = knowledgeOf(a);
  const inB = knowledgeOf(b);
  const aKnowsB = knowsAll(inA, b);
  const bKnowsA = knowsAll(inB, a);
  if (aKnowsB && bKnowsA) return b.ops.length < a.ops.length ? b : a;
  if (aKnowsB) return a;
  if (bKnowsA) return b;

  // Keeps the larger snapshot. If an edit was made without all of it, the smaller one, with the history between the two.
  for (const [doc, other] of foldedCount(a) >= foldedCount(b) ? [[a, b], [b, a]] as const : [[b, a], [a, b]] as const) {
    const folded = foldedBy(doc);
    const ops = new Map<string, RichTextOp>();
    for (const op of [...doc.ops, ...other.ops]) if (!isFolded(folded, op.id)) ops.set(idKey(op.id), op);
    if (knowsAll({ folded, ops: new Set(ops.keys()) }, other) && isOnTopOf(doc.base, ops)) return replay(doc.base, ops);
  }
  return mergeTexts(a, b);
}

const foldedCount = (doc: RichTextDoc): number => (doc.base?.version ?? []).reduce((sum, [, seq]) => sum + seq, 0);

/**
 * For copies that lack each other's history, because one was compacted before the other had synced. Finds the last text
 * that both had, and puts what each one changed since then next to each other.
 */
function mergeTexts(a: RichTextDoc, b: RichTextDoc): RichTextDoc {
  const [first, second] = [a, b].sort((x, y) => (x.text < y.text ? -1 : x.text > y.text ? 1 : 0)) as [RichTextDoc, RichTextDoc];
  const text = commonText(first, second) ?? commonText(second, first) ?? sameEnds(first.text, second.text);
  const frontier: RichTextId[] = [["_start", 1]];
  const start: RichTextDoc = { text, base: { text, version: frontier, frontier }, ops: [], frontier };
  const merged = mergeRichText(richTextDiff(start, "1", first.text), richTextDiff(start, "2", second.text));
  const version = versionOf(a, b);
  return { text: merged.text, base: { text: merged.text, version, frontier: version }, ops: [], frontier: version };
}

/** What the text of a document was when it only had edits that the other one's snapshot folded. */
function commonText(doc: RichTextDoc, { base }: RichTextDoc): string | undefined {
  const folded = new Map<string, number>(base?.version);
  if (!base || !(doc.base?.version ?? []).every((id) => isFolded(folded, id))) return undefined;
  const ops = new Map(doc.ops.filter(({ id }) => isFolded(folded, id)).map((op) => [idKey(op.id), op]));
  return replay(doc.base, ops).text;
}

/** The start and the end that two texts share. */
function sameEnds(a: string, b: string): string {
  const least = Math.min(a.length, b.length);
  let start = 0;
  while (start < least && a[start] === b[start]) start++;
  let end = 0;
  while (end < least - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return a.slice(0, start) + a.slice(a.length - end);
}

/** The document that a snapshot and the edits on top of it give. */
function replay(base: RichTextBase | undefined, byKey: Map<string, RichTextOp>): RichTextDoc {
  // Canonical topological sort (Kahn's algorithm breaking ties deterministically by `compareId`).
  const keys = [...byKey.keys()];
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  const hasChild = new Set<string>();

  for (const k of keys) {
    inDegree.set(k, 0);
    children.set(k, []);
  }
  for (const [k, op] of byKey) {
    let deg = 0;
    for (const p of op.parents) {
      const pk = idKey(p);
      if (!byKey.has(pk)) continue;
      deg++;
      children.get(pk)!.push(k);
      hasChild.add(pk);
    }
    inDegree.set(k, deg);
  }

  const ready: RichTextOp[] = [];
  for (const [k, deg] of inDegree) {
    if (deg === 0) ready.push(byKey.get(k)!);
  }
  ready.sort((x, y) => compareId(x.id, y.id));

  const sortedOps: RichTextOp[] = [];
  const sortedKeys: string[] = [];
  const keyToIdx = new Map<string, number>();

  while (ready.length > 0) {
    const op = ready.shift()!;
    const k = idKey(op.id);
    const idx = sortedOps.length;
    sortedOps.push(op);
    sortedKeys.push(k);
    keyToIdx.set(k, idx);

    for (const childKey of children.get(k)!) {
      const nextDeg = inDegree.get(childKey)! - 1;
      inDegree.set(childKey, nextDeg);
      if (nextDeg === 0) {
        const childOp = byKey.get(childKey)!;
        // Insert into `ready` keeping ascending `compareId` order.
        let lo = 0;
        let hi = ready.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (compareId(ready[mid]!.id, childOp.id) < 0) lo = mid + 1;
          else hi = mid;
        }
        ready.splice(lo, 0, childOp);
      }
    }
  }

  // Minimal frontier = ops with no children in the merged DAG.
  const frontier: RichTextId[] = [];
  for (const op of sortedOps) {
    if (!hasChild.has(idKey(op.id))) frontier.push([op.id[0], op.id[1]]);
  }
  frontier.sort(compareId);

  // Precompute causal ancestor bitsets for fast Eg-walker prepare-version retreat/advance.
  const n = sortedOps.length;
  const words = Math.ceil(n / 32);
  const ancestors: Uint32Array[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const bits = new Uint32Array(words);
    const op = sortedOps[i]!;
    for (const p of op.parents) {
      const pIdx = keyToIdx.get(idKey(p));
      if (pIdx === undefined) continue;
      bits[pIdx >>> 5]! |= 1 << (pIdx & 31);
      const pAnc = ancestors[pIdx]!;
      for (let w = 0; w < words; w++) bits[w]! |= pAnc[w]!;
    }
    ancestors[i] = bits;
  }

  // Ephemeral FugueMax tree + Eg-walker prepare-version state (discarded after merge).
  const root: FugueNode = {
    agent: "",
    seq: -1,
    offset: -1,
    char: "",
    parent: null,
    leftChildren: [],
    rightChildren: [],
    inPrepare: true,
    prepareDelCount: 0,
    effectDelCount: 0,
  };

  // The snapshot is one run of text that every edit already has.
  let last = root;
  for (const [offset, char] of (base?.text ?? "").split("").entries()) {
    const node: FugueNode = { agent: "", seq: 0, offset, char, parent: null, leftChildren: [], rightChildren: [], inPrepare: true, prepareDelCount: 0, effectDelCount: 0 };
    attachFugueNode(last, null, node);
    last = node;
  }

  const opInsertedNodes: (FugueNode[] | undefined)[] = new Array(n);
  const opDeletedNodes: (FugueNode[] | undefined)[] = new Array(n);
  const currentVersion = new Uint32Array(words);

  const applyRetreat = (opIdx: number) => {
    const ins = opInsertedNodes[opIdx];
    if (ins) {
      for (let i = 0; i < ins.length; i++) ins[i]!.inPrepare = false;
      return;
    }
    const del = opDeletedNodes[opIdx];
    if (del) {
      for (let i = 0; i < del.length; i++) del[i]!.prepareDelCount--;
    }
  };

  const applyAdvance = (opIdx: number) => {
    const ins = opInsertedNodes[opIdx];
    if (ins) {
      for (let i = 0; i < ins.length; i++) ins[i]!.inPrepare = true;
      return;
    }
    const del = opDeletedNodes[opIdx];
    if (del) {
      for (let i = 0; i < del.length; i++) del[i]!.prepareDelCount++;
    }
  };

  for (let i = 0; i < n; i++) {
    const target = ancestors[i]!;
    // Retreat ops in `currentVersion` not in `target`, and advance ops in `target` not in `currentVersion`.
    for (let w = 0; w < words; w++) {
      const cur = currentVersion[w]!;
      const tgt = target[w]!;
      let retreat = cur & ~tgt;
      while (retreat !== 0) {
        const lsb = retreat & -retreat;
        const bit = 31 - Math.clz32(lsb);
        applyRetreat((w << 5) + bit);
        retreat ^= lsb;
      }
      let advance = ~cur & tgt;
      while (advance !== 0) {
        const lsb = advance & -advance;
        const bit = 31 - Math.clz32(lsb);
        applyAdvance((w << 5) + bit);
        advance ^= lsb;
      }
      currentVersion[w] = tgt;
    }

    const op = sortedOps[i]!;
    if (op.kind === "ins") {
      const text = op.text ?? "";
      const created: FugueNode[] = [];
      if (text.length > 0) {
        const origins = findPrepareOrigins(root, op.pos);
        let leftOrigin = origins.leftOrigin;
        const rightOrigin = origins.rightOrigin;
        for (let offset = 0; offset < text.length; offset++) {
          const node: FugueNode = {
            agent: op.id[0],
            seq: op.id[1],
            offset,
            char: text[offset]!,
            parent: null,
            leftChildren: [],
            rightChildren: [],
            inPrepare: true,
            prepareDelCount: 0,
            effectDelCount: 0,
          };
          attachFugueNode(leftOrigin, offset === 0 ? rightOrigin : null, node);
          created.push(node);
          leftOrigin = node;
        }
      }
      opInsertedNodes[i] = created;
      currentVersion[i >>> 5]! |= 1 << (i & 31);
    } else {
      const targets = findDeleteTargets(root, op.pos, op.len ?? 0);
      for (let t = 0; t < targets.length; t++) {
        const node = targets[t]!;
        node.prepareDelCount++;
        node.effectDelCount++;
      }
      opDeletedNodes[i] = targets;
      currentVersion[i >>> 5]! |= 1 << (i & 31);
    }
  }

  // Materialize plain text from the ephemeral Fugue tree; tree is GC'd immediately on return.
  const chars: string[] = [];
  visitInOrder(root, (node) => {
    if (node !== root && node.effectDelCount === 0) chars.push(node.char);
  });

  return {
    text: chars.join(""),
    ...(base && { base }),
    ops: sortedOps,
    frontier,
  };
}
