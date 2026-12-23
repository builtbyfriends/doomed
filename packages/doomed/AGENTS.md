# Writing an app with Doomed

This is for the agents that write the app. Apps are TypeScript. An app is made of features. A feature has all of its state, the only code that changes it, and a view. This isn't React: there are no hooks and no `fetch`, and app code never waits. The entry module, such as `src/app.tsx`, has an `app` as its default export. Put each feature in its own file.

```tsx
import { feature, Input, list, optional, Press, record, Stack, Text, text } from "doomed";

const Contact = record({ id: text(), name: text() });

export const Contacts = feature("contacts", {
  state: { query: text(), selected: optional(text()), newName: text() },

  reads: {
    contacts: {
      value: list(Contact),
      request: (s) => ({ get: "/contacts", query: { q: s.query } }),
      changed: (s, contacts) => {
        if (!contacts.some((c) => c.id === s.selected)) s.selected = null;
      },
    },
  },

  writes: {
    rename: {
      input: { id: text(), name: text() },
      request: ({ id, name }) => ({ post: `/contacts/${id}/rename`, body: { name } }),
      done: (s) => { s.newName = ""; },
      refresh: ["contacts"],
    },
  },

  actions: {
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    select: {
      input: { id: text() },
      run: (s, { id }, { data, ignore }) => {
        s.selected = id;
        if (!data.rename.running) ignore("rename"); // clears its error
      },
    },
    typeName: { input: { name: text() }, run: (s, { name }) => { s.newName = name; } },
    save: {
      run: (s, _, { data, writes }) => {
        if (s.selected && !data.rename.running) writes.rename({ id: s.selected, name: s.newName });
      },
    },
    retry: { run: (_s, _, { refresh }) => refresh("contacts") },
  },

  checks: {
    "The selected contact is in the list": (s, { contacts }) =>
      s.selected === null || !contacts.ready || contacts.refreshing || contacts.value.some((c) => c.id === s.selected),
  },

  view: (s, a, { contacts, rename }) => (
    <Stack gap="md">
      <Text size="lg" role="heading">Contacts</Text>
      <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
      {contacts.status === "loading" && <Text color="muted">Loading</Text>}
      {contacts.status === "failed" && (
        <Stack direction="row"><Text role="alert" color="danger">{contacts.error}</Text><Press label="Try again" onPress={() => a.retry()} /></Stack>
      )}
      {contacts.ready && (
        <Stack label="Results">
          {contacts.value.map((c) => <Press key={c.id} label={c.name} selected={c.id === s.selected} onPress={() => a.select({ id: c.id })}><Text>{c.name}</Text></Press>)}
        </Stack>
      )}
      {s.selected && (
        <Stack direction="row">
          <Input label="New name" value={s.newName} onChange={(name) => a.typeName({ name })} onSubmit={() => a.save()} />
          <Press label="Save" color="accent" disabled={rename.running} onPress={() => a.save()} />
        </Stack>
      )}
      {rename.error !== null && <Text role="alert" color="danger">{rename.error}</Text>}
    </Stack>
  ),
});
```

```tsx
// src/app.tsx
import { app } from "doomed";
import { Contacts } from "./contacts";
export default app({ title: "Contacts", features: [Contacts], view: () => <Contacts /> });
```

## Parts of a feature

- **state** uses field types: `text()`, `number()`, `flag()`, `choice(["a", "b"])`, `optional(text())`, `list(...)`, `map(...)` (text keys) and `record({ ... })`. An argument is the first value: `number(25)`. Compute what you can in the view, rather than storing it.
- **actions** are the only code that changes state. `run(s, input, { now, random, writes, data, uses, refresh, ignore })` changes `s` directly. `now` is the time in milliseconds. `random()` is a number from 0 to 1. If an action throws, its changes are undone.
- **reads** are data from the server. `request(s, uses)` returns the request that the state needs, or null. Doomed sends it when it changes, keeps each reply under its request, and shows only the reply for the current request. A read is `{ status, ready, value, error, refreshing, last }`. Check `ready` before you use `value`. `last` is the most recent value, even while a different request is loading, so don't copy fetched data into state. An earlier request that is needed again shows its kept reply without a new request, until a `refresh` of that read clears the others. A failed read stays failed until `refresh("name")`. `changed(s, value, c)` is optional. It runs when the value is different, also for a kept reply, to correct state that depends on it. A field that can be missing from a reply is `optional`, and is then null.
- **writes** change something on the server. `writes.name(input)` in an action starts one. Then `done(s, { input, result }, c)` or `failed(s, { input, error }, c)` runs, and can start other writes. `result` needs a field type in `result:`. `refresh` lists reads of this feature to fetch again after it succeeds. With `latest: true`, only the reply to the newest request counts. `ignore("name")` in an action drops the calls that aren't sent yet, makes the replies that are still on their way not count, and clears the status.
  - Each write has a status in `data`, next to the reads: `{ running, sent, error, result }`. `running` is true from the call until the reply, and `sent` is true while it's on its way. `error` and `result` are from the last reply, and are null when there is none. So don't keep them in state. There is one status for each write, not for each input. To show which row is saving, keep that in state.
  - `queue: "cart"` sends the writes with that queue one at a time, in the order of the calls. If one fails, the next is still sent.
  - `wait: 1000` sends a write that long after its last call. A new call replaces the one that waits. `writes.name(input, { wait: 0 })` sends it without the wait.
  - A write can't have the name of a read in the same feature.
- **timers** run an action again and again: `timers: { tick: { every: (s) => s.running ? 1000 : null, run: (s, { now, writes }) => { ... } } }`. Return `"frame"` to run once on each display refresh, or null to stop the timer. Ticks can be late.
- **checks** are rules that must be true after every step: `(s, data, uses) => boolean`. Write them from the brief, before the code. Checks run in `start`, `test`, `explore`, and `check`, and are stripped automatically from production `build`, `dmg`, `publish`, and `web` bundles.
- **uses** gives access to other features: `uses: { Contacts }`. Then `uses.Contacts` has `state`, `data` and `actions`, and in an action also `refresh("contacts")`. Only a feature's own actions change its state.
- **view(s, a, data, uses)** returns elements. It can't change anything except by calling actions. A feature is an element: `<Contacts />`. A component is a function that takes props and returns elements. It runs again only when its props change, so make each row of a long list a component with a `key`, and give it only what it shows: `<Row key={c.id} contact={c} selected={c.id === s.selected} onSelect={() => a.select({ id: c.id })} />`. A component must show the same for the same props.

## Elements & UI kit

Foundations: `Text` (`size`, `color`: text, muted, danger, success; `role`: heading, status, alert), `Stack` (`direction`, `gap`, `align`: start, center, end; `start`, `end` composable slots; `label`, `divided`, `spread`), `Divider`, `Surface` (`color`, `label`), `Press` (`label`, `onPress`, `disabled`, `selected`), `Input` (`label`, `value`, `onChange(value)`, `onSubmit`, `disabled`), `Choice` (`label`, `value`, `options`, `onChange(value)`, `disabled`), `Canvas` (`label`, `width`, `height`, `shapes`, `onStart({ x, y })`, `onMove({ x, y })`, `disabled`). `Press` and `Surface` also have a `color` that says what they mean: accent, danger or success. A `Stack` or `Surface` with a `label` is a group with that name. There are no other foundations or arbitrary CSS styles.

Built-in token-constrained components (composed from foundations, zero external styles): `Badge`, `Banner`, `Card`, `Section`, `Toggle`, `Progress`, `EmptyState`, and `FieldRow`.

Deterministic motion helpers: `clamp`, `lerp`, `ease` (`linear`, `in`, `out`, `inOut`), `tween`, and closed-form `spring` (paired with `motion` design tokens `fast` / `slow` and `"frame"` timers).

- **Buttons:** Give the main action of a screen `color="accent"`, and only that one. Give one that destroys something `color="danger"`. A button is as wide as its text. In a list, name the row in the `label` and keep the text short: `<Press label="Add Mug" onPress={…}>Add</Press>`. A `Press` with elements in it, such as `<Press label={c.name} …><Text>{c.name}</Text></Press>`, takes the whole width.
- **Lists & alignment:** Put `<Stack divided>` in a `<Surface>` for a line between rows, or `<Divider />` between sections. Make each row a `<Stack direction="row" spread>` or use `start={...}` / `end={...}` slots to pin controls to opposite ends of a row. Use `align="start" | "center" | "end"` for cross-axis alignment.
- **Colors and sizes:** `design` in `doomed.config.ts` has the app's own values: `theme` ("system", "light" or "dark"), `color` with a light and a dark value for each name, `space`, `text`, `radius`, and `motion` (`fast`, `slow`). You can't add names. `check` finds colors that people can't read.
- **Accessibility:** Every label and role (`heading`, `status`, `alert`, button, input, choice option, canvas) maps automatically to native macOS VoiceOver (`NSAccessibility`) and browser ARIA attributes on `doomed web`.

A `Canvas` is for drawings. Its `shapes` are lines, `{ points: [x, y, x, y], stroke, color, fill }`, text, `{ x, y, text, size, color }`, and packed batches for many shapes: `rects(count)` (`batch.add(x, y, width, height, color)`), `circles(count)` (`batch.add(x, y, radius, color)`), and `lines(count)` (`batch.add(x1, y1, x2, y2, stroke, color)`), from the top left of the canvas. `onStart` and `onMove` get the points when someone draws a line in it.

## Tests

Checks are rules for every moment. Tests are for what must happen: keep one for each promise in the brief, in files that end in `.test.ts`. A test uses the app like a person. Nothing waits, so tests take milliseconds.

`api.ts` next to the entry module is the server for tests and commands. It exports `createServer()`, which returns `{ data, handle(method, path, query, body) }`. `data` is everything that the server has, as plain data. `handle` returns `{ status, body }`. An error has the body `{ error: "..." }`.

```ts
// contacts.test.ts
import { test } from "doomed/test";

test("A failed rename keeps the name", (t) => {
  t.press("Ann Lee");
  t.type("New name", "Ann Li");
  t.fail("contacts.rename", "Server is down");
  t.press("Save");
  t.sees("Server is down");
  t.succeed("contacts.rename");
  t.press("Save");
  t.sees("Ann Li", "Results"); // in the group labeled Results
});
```

`t` has `press`, `type`, `choose`, `submit`, `draw(label, points)`, `wait(seconds)`, `sleep(seconds)` (timers run late), `hold(name)`, `release(name, which)`, `fail(name, error)`, `succeed(name)`, `open()` (start the app with nothing saved, for example after you changed `server`), `relaunch()` (quit, and open it again with its state), `sees(text, group)`, `seesNo(text, group)`, `enabled(label)`, `disabled(label)`, `equal(got, expected)`, `screen(group)` (as text, with buttons as `[Label]`), `server` (the server's data, which you can change) and `sent` (requests so far).

## Saved state

Doomed saves the state on the computer, and the next launch continues with it. Reads are fetched again. A write that had no reply when the app closed gets `failed`, because nobody knows if the server did it, and its status has the error. A write that wasn't sent yet is sent.

An open app also gets new versions of its code. It keeps its state, its data, its requests and what the person is typing. A new field gets its first value. `doomed publish` stops if a change would lose state that people have, and names each field. To keep it, tell the new version where it was:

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
| `outline` | The features: state, actions, reads, writes, timers and checks |
| `map` | Semantic Markdown UI map combining screen, state, and available actions (`--at 12` for a past step) |
| `screen`, `state shop.cart` | What the app shows and has. `--at 12` is after step 12 |
| `press "Save"`, `type "Search" "pen"`, `choose "Size" "large"`, `submit "Search"`, `draw "Sketch" "M10 10 L90 40"` | Use the app as a person does. `--in "Mug"` picks the control in that group, and `--nth 2` the second one. Part of a group's label is enough if no other group has it. `draw` takes the path of an SVG |
| `assert "Mug" --in "Cart"` | Assert visible text (optionally inside a group) and record the check in the session |
| `save-test cart.test.ts "Add mug"` | Export the recorded semantic session steps and assertions into a deterministic `.test.ts` file |
| `do shop.add '{"id":"p1"}'` | Run an action |
| `wait 5s`, `sleep 60s` | Let time pass. After `sleep`, timers run late |
| `log`, `rewind 12` | Each step with what changed and what was sent. Go back to a step and continue from there |
| `set shop '{"query":"pen"}'` | Put values into the state |
| `data products.Mug.stock 0` | Change what the test server has, as another person or device could |
| `hold shop.save`, `release shop.save`, `fail shop.save "Down"`, `succeed shop.save` | Make replies wait, arrive or fail |
| `open` | Load the recording of the app's last run on this computer, and replay it |
| `shot screen.jpg` | Render a PNG or JPEG snapshot at any tick (`--at 12 --theme dark`) without launching the app |
| `clip flow.gif --from 0 --to 8 --fps 6` | Render an animated GIF across recorded ticks (`--theme dark`) |
| `mcp` | Start a Model Context Protocol (MCP) stdio server exposing map, actions, assertions, test export, inline JPEG/PNG snapshots, and GIF clips |
| `web` | Bundle the same app for browsers (`--out dist/web --serve --port 3000`) |
| `test`, `explore`, `check` | Tests, random use, and both with the types and the rules |

### The open app

The commands above work on a copy without a window. With `drive` in front, a command works on the app that `doomed start` opened, next to the person who uses it. They see text come in character by character, lines grow, and a ring around what you use. The answer has what changed since your last command, also through the person.

| Command | |
| --- | --- |
| `drive map` | Semantic Markdown map of the running window |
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
