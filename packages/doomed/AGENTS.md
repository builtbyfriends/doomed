# Writing an app with Doomed

TypeScript apps made of features. Each feature owns its local `state`, memoized `derived` selectors, pure synchronous `actions`, `timers`, typed `on` event listeners, invariant `checks`, and `view` (singleton or multi-instance via `scoped: true`). Shared synced data lives in `defineSync`, and cross-feature pub/sub in `defineEvents`. There is no React, no hooks, no `async`/`await`, no `fetch`, no `Date.now()`, no `Math.random()`, and no arbitrary CSS — `doomed check` enforces all of these with inline fix examples.

## Hard Rules (Enforced by `doomed check`)
- Put each feature in its own file under `src/` (**≤300 lines**); pure views under `src/components/` MUST NOT call `feature()` or `defineSync()`.
- Use `{ now, random, uid, scopeId, db, mutate, sync, presence, derived, emit, ui, uses }` from action/mutator context; never call wall-clock, RNG, `setTimeout`, `fetch`, or `console.log`.
- Put filtered/sorted/counted projections in `derived`, bind optimistic local UI rollback to `sync.revertOnReject(mid, patch)`, use `scoped: true` for multi-instance panes/editors, and `defineEvents` instead of circular `uses`.
- Preserve every `was(...)` and `dropped` schema migration across releases (`doomed guide evolution`).
- Space comes from `gap`, `padding`, `minHeight` and `end`, never from an empty `Canvas`, `Stack` or `Text`. Use a token when it has the value (`gap="sm"`, not `gap={8}`), and `defineColor` for a color that you need three times.
- Give every list row a `label` (e.g. `<Press label={c.name}>` or `<Surface label={row.title}>`) and put `color="accent"` on the single primary action.

## Worked Example (Zero-Split-Attention Reference)
```tsx
import { choice, collection, defineSync, feature, Input, optional, Press, Stack, Text, text } from "doomed";

const Contact = collection("contacts", { name: text(), email: text() });

export const sync = defineSync({
  collections: { contacts: Contact },
  presence: {
    cursors: true,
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
  derived: {
    shown: (s, db) => {
      const q = s.query.toLowerCase();
      return db.contacts.all().filter((c) => c.name.toLowerCase().includes(q));
    },
  },
  actions: {
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    select: { input: { id: text() }, run: (s, { id }) => { s.selected = id; s.error = ""; } },
    typeName: { input: { name: text() }, run: (s, { name }) => { s.newName = name; } },
    save: {
      run: (s, _, { mutate, sync: ctrl }) => {
        if (!s.selected) return;
        const prev = s.newName;
        const mid = mutate.rename({ id: s.selected, name: prev });
        s.newName = "";
        s.error = "";
        ctrl.revertOnReject(mid, { newName: prev });
      },
    },
  },
  onRejected: (s, rejection) => {
    if (rejection.name === "rename") s.error = rejection.error;
  },
  checks: {
    "The selected contact exists": (s, db) => s.selected === null || db.contacts.has(s.selected),
  },
  view: (s, a, db, _uses, d) => (
    <Stack gap="md">
      <Text size="lg" role="heading">Contacts</Text>
      <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
      {db.sync.status === "offline" && <Text color="warning">{`Offline · ${db.sync.pendingCount} pending`}</Text>}
      <Stack label="Results">
        {d.shown.map((c) => (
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
  ),
});
```

```tsx
// src/app.tsx
import { app } from "doomed";
import { Contacts, sync } from "./contacts";
export default app({ title: "Contacts", sync, features: [Contacts], view: () => <Contacts /> });
```

## Dev & Delivery Loop (Do-Confirm)
1. Inspect dead code & feature graph: `doomed outline --deps --dead --json`
2. Look at each screen you changed, in both themes: `doomed shot screen.png --theme dark`. Open the picture and fix what looks wrong (`doomed guide ui`, "Look at it")
3. Verify types, AST rules, audit, saved-shape, tests, and fuzzing: `doomed check --json`
4. Export Vein signing key (once): `doomed keys --ssh`
5. Produce signed Ed25519/SSHSIG check receipt: `doomed check --sign-receipt --json`
6. Ship canary, inspect rollbacks, and promote: `doomed publish --channel canary --require-receipt --json` -> `doomed incidents --open --json` -> `doomed promote --from canary --to lkgr --json`

## Self-Teaching Topic Index (`doomed guide <topic> --json`)
Pull exact docs on demand via `doomed guide <topic>` (or `doomed guide --schema --json`, `doomed doc-lint --json`):

| Topic | Local Source | Covers |
| :--- | :--- | :--- |
| `sync` | `docs/guide/sync.md` | `defineSync`, `derived`, `scoped`, `defineEvents`, `revertOnReject`, Cloudflare DO / RBSR, presence |
| `ui` | `docs/guide/ui.md` | Foundations, UI kit, design tokens, contrast, a11y, motion helpers, `Canvas` batches |
| `interactions` | `docs/guide/interactions.md` | Pure behaviors, `defineInteraction`, Layer 3 primitives, `screen()`/`createRouter()`, `createAgent`/WebMCP |
| `testing` | `docs/guide/testing.md` | `AppTest`, `api.ts`, `explore` `dm1_` replay tokens, `chaos`, `open`/`rewind`, `save-test` |
| `evolution` | `docs/guide/evolution.md` | SQLite/IndexedDB durability, hot-swap live updates, `was(...)`, `dropped` |
| `delivery` | `docs/guide/delivery.md` | `keys --ssh`, `check --sign-receipt`, `publish`, `promote`, `incidents`, Vein landing |
| `drive` | `docs/guide/drive.md` | Live window `drive map`/`diff`/`rev`/`audit`/`perf`/`wait`/`goto`/`shot` |
| `cli` | `docs/guide/cli.md` | Full command matrix, exit codes, HATEOAS `--json` `next_actions` envelopes |
| `mcp` | `docs/guide/mcp.md` | Compact 5-tool MCP (`doomed_guide`, `doomed_inspect`, `doomed_act`, `doomed_verify`, `doomed_drive`) |

Multi-step playbooks: `skills/doomed-feature-loop/SKILL.md` | `skills/doomed-interactions/SKILL.md` | `skills/vein-delivery-loop/SKILL.md` | `skills/doomed-incident-triage/SKILL.md`.
