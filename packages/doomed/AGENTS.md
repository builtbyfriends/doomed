# Writing an app with Doomed

This is for the agents that write the app. Apps are TypeScript. An app is made of features. A feature has all of its state, the only code that changes it, and a view. This isn't React: there are no hooks and no `fetch`, and app code never waits. The entry module, such as `src/app.tsx`, has an `app` as its default export. Put each feature in its own file.

```tsx
import { choice, collection, defineSync, feature, Input, optional, Press, Stack, Text, text } from "doomed";

const Contact = collection("contacts", { name: text(), email: text() });

export const sync = defineSync({
  collections: { contacts: Contact },
  presence: {
    cursors: true, // automatic 120 FPS live multiplayer cursors + pointer capture
    state: { name: text("User"), color: choice(["accent", "info", "warning", "success", "danger"]) },
  },
  mutators: {
    rename: {
      input: { id: text(), name: text() },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, name }) => { tx.contacts.patch(id, { name }); },
    },
  },
});

export const Contacts = feature("contacts", {
  sync,
  state: { query: text(), selected: optional(text()), newName: text(), error: text() },

  actions: {
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    select: { input: { id: text() }, run: (s, { id }) => { s.selected = id; s.error = ""; } },
    typeName: { input: { name: text() }, run: (s, { name }) => { s.newName = name; } },
    save: {
      run: (s, _, { mutate }) => {
        if (!s.selected) return;
        mutate.rename({ id: s.selected, name: s.newName });
        s.newName = "";
        s.error = "";
      },
    },
  },

  onRejected: (s, rejection) => {
    if (rejection.name === "rename") {
      s.newName = rejection.input.name;
      s.error = rejection.error;
    }
  },

  checks: {
    "The selected contact exists": (s, db) => s.selected === null || db.contacts.has(s.selected),
  },

  view: (s, a, db) => {
    const q = s.query.toLowerCase();
    const shown = db.contacts.all().filter((c) => c.name.toLowerCase().includes(q));
    return (
      <Stack gap="md">
        <Text size="lg" role="heading">Contacts</Text>
        <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
        {db.sync.status === "offline" && <Text color="warning">{`Offline · ${db.sync.pendingCount} pending`}</Text>}
        <Stack label="Results">
          {shown.map((c) => (
            <Press key={c.id} label={c.name} selected={c.id === s.selected} onPress={() => a.select({ id: c.id })}>
              <Text>{c.name}</Text>
            </Press>
          ))}
        </Stack>
        {s.selected && (
          <Stack direction="row">
            <Input label="New name" value={s.newName} onChange={(name) => a.typeName({ name })} onSubmit={() => a.save()} />
            <Press label="Save" color="accent" onPress={() => a.save()} />
          </Stack>
        )}
        {s.error && <Text role="alert" color="danger">{s.error}</Text>}
      </Stack>
    );
  },
});
```

```tsx
// src/app.tsx
import { app } from "doomed";
import { Contacts, sync } from "./contacts";
export default app({ title: "Contacts", sync, features: [Contacts], view: () => <Contacts /> });
```

## Parts of a feature & sync engine

- **state** holds device-local UI state (`query`, `selected`, `draft`) using field types: `text()`, `secret()` (redacted in logs, recordings, and agent inspection), `number()`, `flag()`, `choice(["a", "b"])`, `optional(...)`, `list(...)`, `map(...)`, `record({ ... })`, and collaborative `richText()` (opt-in Eg-walker + FugueMax CRDT with `richTextFrom`, `richTextDiff`, `richTextInsert`, `richTextDelete`, `richTextSplice`, and `mergeRichText`, tree-shaken when unused). Compute what you can in the view rather than storing it.
- **sync (`defineSync`)** holds normalized, server-synced domain `collections`, deterministic optimistic `mutators`, and optional ephemeral real-time `presence`:
  - **collections**: `collection("issues", { title: text(), status: choice(...) }, { indexes: { byStatus: ["status"] } })`. Every record automatically has a string primary key `id: text()`. Read in views/actions/checks via `db.<col>.get(id)`, `.has(id)`, `.all()`, `.count()`, `.by(index, ...keys)` (O(1) indexed), and `.hasPending(id)`. Fields declared with `richText()` auto-merge concurrent offline edits via Eg-walker + FugueMax on both client rebase and server commit without character interleaving.
  - **mutators**: Pure synchronous functions `(tx, input, { now, actor }) => void` that apply optimistically on the client in 0 ms via a copy-on-write overlay, persist immediately to SQLite WAL (desktop) or IndexedDB / optional `OpfsSqliteSyncStorage` (web), push idempotently over `POST /sync/push`, and rebase cleanly when confirmed deltas arrive from `POST /sync/pull` (zero flicker!). Optional `coalesceKey` coalesces consecutive unsent mutations; optional `inverse: (tx, input, ctx) => ({ name, input }) | null` enables origin-scoped selective collaborative `sync.undo()` / `sync.redo()` (`db.sync.canUndo`, `db.sync.canRedo`) without clobbering peers' concurrent edits.
  - **presence & live cursors**: Set `presence: { cursors: true, state: { name: text(), color: choice(...) } }` to get automatic native + web pointer tracking and zero-relayout 120 FPS spring-interpolated remote cursors projected across window sizes via semantic anchors and Canvas bounds. Read peers via `db.presence.peers` and update custom ephemeral fields via `presence.set(...)` in actions (never written to disk or the mutation outbox).
  - **sync status & rejections**: `db.sync` exposes `{ status, online, bootstrapped, pendingCount, lastSyncedAt, error, rejections, canUndo, canRedo }`. Permanent server rejections (`throw reject(code, msg)`) roll back the optimistic edit automatically without blocking subsequent outbox mutations, prune stale undo entries, and invoke `onRejected(state, rejection, ctx)` on features.
- **actions** are the only code that changes state. `run(s, input, { now, random, uid, db, mutate, sync, presence, uses })` changes `s` directly and calls `mutate.<name>(input)` for synced mutations. `uid()` generates a deterministic sortable ID identical across replay and server execution. If an action throws, both state changes and optimistic mutations roll back atomically.
- **timers** run an action repeatedly: `timers: { tick: { every: (s, db) => s.running ? 1000 : null, run: (s, { now, mutate }) => { ... } } }`. Return `"frame"` to run once on each display refresh, or null to stop the timer.
- **checks** are invariants that must hold after every step (including optimistic and offline states): `(s, db, uses) => boolean`. Stripped automatically from production builds.
- **uses** gives access to other features: `uses: { Contacts }` → `uses.Contacts.state` and `uses.Contacts.actions`.
- **view(s, a, db, uses)** returns elements. Components rerun only when props change; untouched confirmed/overlay rows preserve exact object identity (`===`) so list rows stay 120 FPS.

## Elements & UI kit

Foundations: `Text` (`size`: xs, sm, md, lg, xl; `color`: text, muted, accent, info, warning, danger, success; `role`: heading, status, alert), `Stack` (`direction`, `gap`, `align`: start, center, end; `start`, `end` composable slots; `label`, `divided`, `spread`), `Divider`, `Surface` (`color`: surface, surfaceLow, surfaceHigh, accent, info, warning, danger, success; `padding`: xs, sm, md; `radius`: sm, md, lg, full; `label`), `Press` (`label`, `onPress`, `disabled`, `selected`, `color`), `Input` (`label`, `value`, `secure`, `onChange(value)`, `onSubmit`, `disabled`), `Choice` (`label`, `value`, `options`, `onChange(value)`, `disabled`), `Canvas` (`label`, `width`, `height`, `shapes`, `onStart({ x, y })`, `onMove({ x, y })`, `disabled`). A `Stack` or `Surface` with a `label` is a group with that name. There are no other foundations or arbitrary CSS styles.

Built-in token-constrained components (composed from foundations, zero external styles): `Badge`, `Banner`, `Card`, `Section`, `Toggle`, `Progress`, `EmptyState`, and `FieldRow`.

Deterministic motion helpers: `clamp`, `lerp`, `ease` (`linear`, `in`, `out`, `inOut`), `tween`, and closed-form `spring` (paired with `motion` design tokens `fast` / `slow` and `"frame"` timers).

- **Buttons:** Give the main action of a screen `color="accent"`, and only that one. Give one that destroys something `color="danger"`. A button is as wide as its text. In a list, name the row in the `label` and keep the text short: `<Press label="Add Mug" onPress={…}>Add</Press>`. A `Press` with elements in it, such as `<Press label={c.name} …><Text>{c.name}</Text></Press>`, takes the whole width.
- **Lists & alignment:** Put `<Stack divided>` in a `<Surface>` for a line between rows, or `<Divider />` between sections. Make each row a `<Stack direction="row" spread>` or use `start={...}` / `end={...}` slots to pin controls to opposite ends of a row. Use `align="start" | "center" | "end"` for cross-axis alignment.
- **Colors and sizes:** `design` in `doomed.config.ts` has the app's own values: `theme` ("system", "light" or "dark"), `color` with a light and a dark value for each name, `space`, `text`, `radius`, and `motion` (`fast`, `slow`). You can't add names. `check` finds colors that people can't read.
- **Accessibility:** Every label and role (`heading`, `status`, `alert`, button, input, choice option, canvas) maps automatically to native macOS VoiceOver (`NSAccessibility`) and browser ARIA attributes on `doomed web`.

A `Canvas` is for drawings. Its `shapes` are lines, `{ points: [x, y, x, y], stroke, color, fill }`, text, `{ x, y, text, size, color }`, and packed batches for many shapes: `rects(count)` (`batch.add(x, y, width, height, color)`), `circles(count)` (`batch.add(x, y, radius, color)`), and `lines(count)` (`batch.add(x1, y1, x2, y2, stroke, color)`), from the top left of the canvas. `onStart` and `onMove` get the points when someone draws a line in it.

## Tests

Checks are rules for every moment. Tests are for what must happen: keep one for each promise in the brief, in files that end in `.test.ts`. A test uses the app like a person. Nothing waits, so tests take milliseconds.

`api.ts` next to the entry module exports `createServer()` using `createSyncServer(sync, { backend: memorySyncBackend({ seed }), mutators? })` from `"doomed/server"` (if omitted, Doomed spins up an automatic in-memory `SyncServer` from `app.sync`).

```ts
// contacts.test.ts
import { test } from "doomed/test";

test("A rejected rename rolls back optimistically and restores the draft", (t) => {
  t.press("Ann Lee");
  t.type("New name", "Ann Li");
  t.rejectNext("rename", "forbidden", "Read-only contact");
  t.press("Save");
  t.sees("Read-only contact");
  t.sees("Ann Lee", "Results");
  t.press("Save");
  t.sees("Ann Li", "Results");
});
```

`t` has `press`, `type`, `choose`, `submit`, `draw(label, points)`, `wait(seconds)`, `sleep(seconds)`, `offline()`, `online()`, `disconnect()`, `pauseSync()`, `resumeSync()`, `push()`, `pull()`, `flushSync()`, `rejectNext(mutator, code, error)`, `movePointer(x, y)`, `leavePointer()`, `setPresence(partial)`, `client(presence?)` (spawn additional simulated clients on the same server!), `open()`, `relaunch()` (preserves SQLite/outbox & feature state across offline restarts), `sees(text, group)`, `seesNo(text, group)`, `enabled(label)`, `disabled(label)`, `equal(got, expected)`, `audit()`, `auditMotion(trigger)`, `budget(limits, run)`, `screen(group)`, `db`, `server`, and `pushed`.

## Durable state & schema evolution

Doomed persists confirmed synced collections, pending outbox mutations, sync cookies, rejections, and versioned feature UI state to `bun:sqlite` WAL on desktop (and IndexedDB + `BroadcastChannel` multi-tab sync on `doomed web`). Offline mutations survive crashes and relaunches and retry idempotently via `(clientId, mutationId)` when back online.

An open app also gets live updates without restarting: the window process keeps the WebSocket/SSE live stream and HTTP sync transport alive across hot swaps. `doomed publish` validates feature state, synced collections, and mutator input shapes against prior releases and blocks publishing if data would be lost unless migrated with `was(...)` or listed in `dropped`.

```ts
import { app, choice, feature, number, text, was } from "doomed";

const Search = feature("search", {
  was: "find", // the feature had this name
  state: {
    query: was("text", text()), // the field had this name
    size: was("size", number(), (old) => Number.parseInt(old) || 0), // it was text
    theme: was(["look", "mode"], choice(["light", "dark"]), (old) => (old === "black" ? "dark" : "light")),
  },
  …
});

export default app({ dropped: ["search.history"], … }); // nobody needs this field
```

Keep each `was` and `dropped` in later versions, because people can skip versions. The conversion runs only if the old value doesn't fit. If it throws or its result doesn't fit, the update fails and the version before it continues.

## Commands

Run these in the folder with `doomed.config.ts`. Run `doomed check` after each change. `doomed` without a command lists all of them.

| Command | |
| --- | --- |
| `outline [--deps] [--dead] [--json]` | The features: state, actions, timers, checks, dependency graph, and unused-item report |
| `map` | Semantic Markdown UI map combining screen, state, and available actions (`--at 12` for a past step) |
| `audit [--at N] [--theme dark] [--motion] [--json]` | Audit layout overlaps, overflow, tiny targets, contrast, hover/focus shift, and motion stability |
| `screen`, `state shop.cart` | What the app shows and has. `--at 12` is after step 12 |
| `press "Save"`, `type "Search" "pen"`, `choose "Size" "large"`, `submit "Search"`, `draw "Sketch" "M10 10 L90 40"` | Use the app as a person does. `--in "Mug"` picks the control in that group, and `--nth 2` the second one. Part of a group's label is enough if no other group has it. `draw` takes the path of an SVG |
| `assert "Mug" --in "Cart"` | Assert visible text (optionally inside a group) and record the check in the session |
| `save-test cart.test.ts "Add mug"` | Export the recorded semantic session steps and assertions into a deterministic `.test.ts` file |
| `do shop.add '{"id":"p1"}'` | Run an action |
| `wait 5s`, `sleep 60s` | Let time pass. After `sleep`, timers run late |
| `log`, `rewind 12` | Each step with what changed and what was sent. Go back to a step and continue from there |
| `set shop '{"query":"pen"}'` | Put values into the state |
| `data products.Mug.stock 0` | Inspect or modify simulated sync server collections |
| `sync`, `offline`, `online`, `push`, `pull`, `reject mutator "code" "msg"` | Inspect sync status/outbox/peers, simulate offline/online, step push/pull, or inject rejections |
| `open` | Load the recording of the app's last run on this computer, and replay it |
| `shot screen.jpg` | Render a PNG or JPEG snapshot at any tick (`--at 12 --theme dark`) without launching the app |
| `clip flow.gif --from 0 --to 8 --fps 6` | Render an animated GIF across recorded ticks (`--theme dark`) |
| `mcp` | Start a Model Context Protocol (MCP) stdio server exposing map, actions, assertions, test export, inline JPEG/PNG snapshots, and GIF clips |
| `dev [--web]` | Run desktop or browser app with instant state-preserving HMR (`--port 3000 --host 127.0.0.1`) |
| `web` | Bundle the same app for browsers (`--out dist/web --serve --watch --port 3000`) |
| `chaos` | Multi-client deterministic chaos fuzzer (`--clients 4 --steps 150 --seed 1`), live HTTP/WS load simulator (`--http --profile flaky-wifi`), or dev chaos proxy (`--proxy --port 4100`) |
| `test`, `explore [--replay TOKEN]`, `check [--strict] [--json]` | Tests, fuzzing with copy-pasteable `dm1_` replay tokens, and full check (types, AST rules, frame audit, tests, explore) |

### The open app

The commands above work on a copy without a window. With `drive` in front, a command works on the app that `doomed dev` or `doomed start` opened, next to the person who uses it. They see text come in character by character, lines grow, and a ring around what you use. The answer has what changed since your last command, also through the person.

| Command | |
| --- | --- |
| `drive map` | Semantic Markdown map of the running window |
| `drive diff [--since N]` | Incremental semantic diff since the last map/diff or revision `N` |
| `drive rev` | Current semantic UI revision number (pass `--revision N` on mutating commands to reject stale UI) |
| `drive audit` | Audit the live window for overlaps, overflow, contrast, and hover/focus layout shift |
| `drive perf` | Live frame timings (`p50`/`p95`/`p99`), redraw counts, memory, and perf warnings |
| `drive wait` | Wait for ms or conditions (`--text`, `--no-text`, `--idle`, `--synced`, `--timeout`) |
| `drive screen` | What the window shows. With `--in "Results"`, all of that group |
| `drive find "ann"` | What has this text anywhere on the screen |
| `drive goto "Ann Lee"` | Scroll to it at once, however long the list is, and flash it |
| `drive flash "Ann Lee"` | Point it out |
| `drive style "Ann Lee" color=danger` | Change how it looks, with the names that elements take: `color`, `size`, `gap`, `direction`. `none` undoes it. It isn't part of the state |
| `drive press`, `type`, `submit`, `choose`, `draw`, `do`, `state`, `outline` | As above. If several controls have the label, say which one with `--in` or `--nth`. `--pace 30` is the milliseconds between characters or points, and 0 does it at once |
| `drive shot window.png` | A picture of the window |
| `drive` | Does each line of its input as soon as it arrives, so you can write many steps without waiting. It ends with exit code 1 if a step failed |

`drive screen` has the size of each `Canvas` and the texts in it. `state` has its points. The points of `draw` start at its top left corner. To add a shape or a text, use an action of the app.

Give each row a `label`, such as `<Surface label={task.title}>`, so that you can name it. For many changes, use one action that takes a list instead of many steps.

To investigate a problem, start with `doomed open`. Each step in `log` has the state before and after it, so find the first step that is wrong. Then use `rewind` to try the corrected code from just before that step.

`check` gives an error for a file with more than 300 lines. Move part of its state to another feature, or part of its view to a component.
