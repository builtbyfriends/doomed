// An app made of features, in its real window: clicks, typing, requests, and an update in the middle of them.
import { dlopen } from "bun:ffi";
import { expect, test } from "bun:test";
import { lookOf } from "@doomed/protocol/tokens";
import { Computer } from "./app";
import { TestProject } from "./project";
import { waitFor } from "./wait";

const TIMEOUT_MS = 60_000;
const APP = "dev.doomed.sample";

const SURFACE = lookOf().color.surface;
/** A button that isn't selected. */
const CONTROL = lookOf().color.control;
const ACCENT_SURFACE = lookOf().tint.accent.fill;
const SELECTED = lookOf().tint.accent.fill;

// Where things are, from the sizes in `tokens.ts`.
/** Left of its text, because it's only as wide as that. */
const BUTTON = [30, 42] as const;
const INPUT = [100, 85] as const;
/** The right end of the box below the input, where there is no text. */
const BOX_END = [600, 139] as const;

/** `Save` enqueues a synced mutation. The box switches color once confirmed by the server (pendingCount === 0). */
const form = ({ label = "Save", selected = false } = {}) => `
  import { app, collection, defineSync, feature, Input, Press, Stack, Surface, Text, text } from "doomed";
  const Profile = collection("profiles", { name: text() });
  const sync = defineSync({
    collections: { profiles: Profile },
    mutators: {
      save: {
        input: { name: text() },
        run: (tx, { name }) => { tx.profiles.put({ id: "me", name }); },
      },
    },
  });
  const Form = feature("form", {
    sync,
    state: { name: text() },
    actions: {
      name: { input: { name: text() }, run: (s, { name }) => { s.name = name; } },
      save: { run: (s, _, { mutate }) => mutate.save({ name: s.name }) },
    },
    view: (s, a, db) => {
      const saved = Boolean(db.profiles.get("me")) && !db.profiles.hasPending("me");
      return (
        <Stack>
          <Press label="${label}" selected={${selected}} onPress={() => a.save()} />
          <Input label="Name" value={s.name} onChange={(name) => a.name({ name })} />
          <Surface color={saved ? "accent" : "surface"}><Text>{s.name || "Nobody"}</Text></Surface>
        </Stack>
      );
    },
  });
  export default app({ title: "Form", sync, features: [Form], view: () => <Form /> });
`;

/** A sync server whose `/sync/push` replies only when the test releases the gate. */
function slowServer() {
  const pushes: any[] = [];
  let savedName: string | undefined;
  let lastMut = 0;
  let version = 1;
  const gate = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    hostname: "localhost",
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/sync/pull") {
        const body = (await request.json()) as any;
        const patch = savedName ? [{ op: "clear" }, { op: "put", collection: "profiles", value: { id: "me", name: savedName } }] : [{ op: "clear" }];
        return Response.json({ cookie: { version }, lastMutationIds: { [body.clientId]: lastMut }, patch });
      }
      if (path === "/sync/push") {
        const body = (await request.json()) as any;
        pushes.push(body);
        await gate.promise;
        for (const m of body.mutations) {
          if (m.id > lastMut) {
            lastMut = m.id;
            savedName = m.input.name;
            version++;
          }
        }
        const patch = savedName ? [{ op: "put", collection: "profiles", value: { id: "me", name: savedName } }] : [];
        return Response.json({
          lastMutationId: lastMut,
          results: body.mutations.map((m: any) => ({ id: m.id, status: "ok" })),
          pull: { cookie: { version }, lastMutationIds: { [body.clientId]: lastMut }, patch },
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  return { pushes, reply: gate.resolve, url: server.url.origin, [Symbol.asyncDispose]: () => server.stop(true) };
}

test("typing, clicks and requests continue through an update", async () => {
  await using server = slowServer();
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: server.url });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  const typed = async () => (await computer.recording(APP)).entries.findLast((entry) => entry.type === "action" && entry.name === "form.name");
  const waitForName = (name: string) =>
    waitFor(`the name to be ${name}`, async () => {
      const entry = await typed();
      return (entry?.type === "action" && entry.input.name === name) || undefined;
    });

  await app.waitForColor(SURFACE, ...BOX_END);
  await app.withoutRestart(async () => {
    await app.click(...INPUT);
    await app.type("Ann");
    await waitForName("Ann");
    await app.click(...BUTTON);
    await waitFor("the push", () => server.pushes[0]);
    await app.click(...INPUT);

    await project.publish(form({ label: "Save now", selected: true }));
    await app.waitForColor(SELECTED, ...BUTTON);
    await app.waitForColor(SURFACE, ...BOX_END);
    // Without another click, because the update kept the caret where it was.
    await app.type("a");
    await waitForName("Anna");

    server.reply();
    await app.waitForColor(ACCENT_SURFACE, ...BOX_END);
  });
  expect(server.pushes[0].mutations[0]).toMatchObject({ name: "save", input: { name: "Ann" } });
  const { from, entries } = await computer.recording(APP);
  expect(from?.state.form).toEqual({ name: "Ann" });
  expect(entries.some(({ type }) => type === "sync:pushed")).toBe(true);
}, TIMEOUT_MS);

test("keys that are typed while an update takes over aren't lost", async () => {
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: "http://localhost:1" });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  await app.click(...INPUT);
  let expected = "";
  let updated = false;
  const publishing = project.publish(form({ selected: true })).then(() => app.waitForColor(SELECTED, ...BUTTON)).then(() => (updated = true));
  while (!updated) {
    const key = "abcdefgh"[expected.length % 8]!;
    expected += key;
    await app.type(key);
    await Bun.sleep(4);
  }
  await publishing;
  // The recording only has what came after the update, and an update can be faster than the keys.
  expected += "z";
  await app.type("z");
  await waitFor("all of the keys", async () => {
    const last = (await computer.recording(APP)).entries.at(-1);
    return (last?.type === "action" && last.input.name === expected) || undefined;
  });
}, TIMEOUT_MS);

test("an update whose view fails is undone, and nothing is lost", async () => {
  await using server = slowServer();
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: server.url });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  await app.click(...INPUT);
  await app.type("Ann");
  await app.click(...BUTTON);
  await waitFor("the push", () => server.pushes[0]);
  await project.publish(form({ selected: true }).replace('s.name || "Nobody"', "(s as any).missing.length"));
  // Only the broken version could take over, so a second recording that starts from the same state is the old version again.
  await waitFor("the version before it", async () => {
    const { from } = await computer.recording(APP);
    return from?.state.form.name === "Ann" || undefined;
  });
  await app.waitForColor(CONTROL, ...BUTTON);
  server.reply();
  await app.waitForColor(ACCENT_SURFACE, ...BOX_END);
  expect(server.pushes).toHaveLength(1);
}, TIMEOUT_MS);

test("durable SQLite state and pending outbox survive quitting and crashing, then sync idempotently on relaunch", async () => {
  await using server = slowServer();
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: server.url });
  await using computer = await Computer.create();
  const nameIs = (name: string) =>
    waitFor(`the name to be ${name}`, async () => {
      const { from, entries } = await computer.recording(APP);
      const last = entries.findLast((entry) => entry.type === "action" && entry.name === "form.name");
      return (last?.type === "action" ? last.input.name : from?.state.form.name) === name || undefined;
    });
  {
    await using app = await computer.launch(project);
    await app.waitForColor(SURFACE, ...BOX_END);
    await app.click(...INPUT);
    await app.type("Ann");
    await nameIs("Ann");
    await app.close();
  }
  {
    await using app = await computer.launch(project);
    await app.waitForColor(SURFACE, ...BOX_END);
    await nameIs("Ann");
    await app.click(...INPUT);
    await app.type("a");
    await nameIs("Anna");
    await app.click(...BUTTON);
    await waitFor("the push", () => server.pushes[0]);
    // Leaving this block kills the process with the window before server replies.
  }
  await Bun.sleep(300);
  server.reply();
  await using app = await computer.launch(project);
  // Relaunched app restores SQLite WAL outbox, retries idempotently, and confirms!
  await app.waitForColor(ACCENT_SURFACE, ...BOX_END);
}, TIMEOUT_MS);

test("an app that can't open with its saved state opens without it, and keeps the file", async () => {
  await using project = await TestProject.create(form().replace('s.name || "Nobody"', '(s.name === "x" ? (s as any).missing.length : s.name) || "Nobody"'), { entry: "src/app.tsx", server: "http://localhost:1" });
  await using computer = await Computer.create();
  {
    await using app = await computer.launch(project);
    await app.waitForColor(SURFACE, ...BOX_END);
    await app.click(...INPUT);
    await app.type("x");
    await Bun.sleep(1_000);
  }
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  expect((await computer.recording(APP)).from).toBeUndefined();
}, TIMEOUT_MS);

test("an update that would lose saved state isn't published until the app says what happens to it", async () => {
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: "http://localhost:1" });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  await app.click(...INPUT);
  await app.type("Ann");
  const renamed = (field: string) =>
    form()
      .replace("state: { name: text() }", `state: { person: ${field} }`)
      .replaceAll("s.name", "s.person")
      .replace("Text, text }", "Text, text, was }");
  await expect(project.publish(renamed("text()"))).rejects.toThrow(/form\.name is gone.*was\("name"/);
  await project.publish(renamed('was("name", text())'));
  await waitFor("the update to have the name", async () => {
    await app.type("a");
    const { from, entries } = await computer.recording(APP);
    const typed = entries.findLast((entry) => entry.type === "action");
    return (from && typed?.type === "action" && /^Anna+$/.test(typed.input.name)) || undefined;
  });
}, TIMEOUT_MS);

/** Boxes in turns of two colors. The button keeps the app's code busy. */
const boxes = `
  import { app, feature, number, Press, Stack, Surface, Text } from "doomed";
  const Boxes = feature("boxes", {
    state: { presses: number() },
    actions: { work: { run: (s) => { s.presses++; const end = Date.now() + 2_500; while (Date.now() < end); } } },
    view: (_, a) => (
      <Stack>
        <Press label="Work" onPress={() => a.work()} />
        {Array.from({ length: 30 }, (_, index) => (
          <Surface color={index < 2 ? "surface" : "accent"}>{Array.from({ length: 5 }, () => <Text>Line</Text>)}</Surface>
        ))}
      </Stack>
    ),
  });
  export default app({ title: "Boxes", features: [Boxes], view: () => <Boxes /> });
`;

test.skipIf(process.platform !== "darwin")("the window scrolls while the app's code is busy", async () => {
  await using project = await TestProject.create(boxes, { entry: "src/app.tsx" });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  await app.click(...BUTTON);
  await Bun.sleep(200);
  const start = performance.now();
  for (let step = 0; step < 20; step++) {
    await app.post({ type: "scroll", by: 21 });
    await Bun.sleep(8);
  }
  await app.waitForColor(ACCENT_SURFACE, ...BOX_END);
  expect(performance.now() - start).toBeLessThan(1_500);
}, TIMEOUT_MS);

/** How often macOS has woken a process, from `rusage_info_v4` in `sys/resource.h`. */
function wakeups(pid: number): number {
  const { symbols: system } = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: ["i32", "i32", "ptr"], returns: "i32" } });
  const usage = Buffer.alloc(512);
  if (system.proc_pid_rusage(pid, 4, usage) !== 0) throw new Error(`Could not read the usage of ${pid}`);
  return Number(usage.readBigUInt64LE(32) + usage.readBigUInt64LE(40));
}

test.skipIf(process.platform !== "darwin")("a window at rest sleeps, and wakes for a click and an update", async () => {
  await using project = await TestProject.create(form(), { entry: "src/app.tsx", server: "http://localhost:1" });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(SURFACE, ...BOX_END);
  await Bun.sleep(2_500);
  const before = wakeups(app.pid);
  {
    // Takes the focus, which isn't use of this window.
    await using elsewhere = await Computer.create();
    await using other = await elsewhere.launch(project);
    expect(other.pid).not.toBe(app.pid);
    await Bun.sleep(2_500);
  }
  await Bun.sleep(2_500);
  // Looking for events 60 times a second gives about 350.
  expect(wakeups(app.pid) - before).toBeLessThan(100);

  const clicked = performance.now();
  await app.click(...INPUT);
  await app.type("Ann");
  await waitFor("the name", async () => (await computer.recording(APP).catch(() => undefined))?.entries.some((entry) => entry.type === "action") || undefined);
  expect(performance.now() - clicked).toBeLessThan(500);

  await Bun.sleep(2_500);
  await project.publish(form({ selected: true }));
  await app.waitForColor(SELECTED, ...BUTTON);
}, TIMEOUT_MS);

const board = (title: string) => `
  import { app, Canvas, feature, Input, list, number, Press, record, Stack, Surface, Text, text } from "doomed";
  const Board = feature("board", {
    state: { draft: text(), rows: list(text()), line: list(number()) },
    actions: {
      type: { input: { draft: text() }, run: (s, { draft }) => { s.draft = draft; } },
      fill: { input: { count: number() }, run: (s, { count }) => { for (let row = 1; row <= count; row++) s.rows.push("Row " + row); } },
      start: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.line = [x, y]; } },
      move: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.line.push(x, y); } },
    },
    view: (s, a) => (
      <Stack>
        <Text>${title}</Text>
        <Input label="Draft" value={s.draft} onChange={(draft) => a.type({ draft })} />
        <Canvas label="Sketch" width={300} height={120} shapes={[{ points: s.line, stroke: 4 }]} onStart={(point) => a.start(point)} onMove={(point) => a.move(point)} />
        {s.rows.map((row) => <Surface key={row} label={row}><Text>{row}</Text></Surface>)}
      </Stack>
    ),
  });
  export default app({ title: "Board", features: [Board], view: () => <Board /> });
`;

test("an agent uses the open app, also through an update", async () => {
  await using project = await TestProject.create(board("One"), { entry: "src/app.tsx" });
  await project.buildForAgents();
  await using computer = await Computer.create();
  await using app = await computer.launch(project, { DOOMED_DRIVE: "1" });
  const drive = (...lines: string[]) => project.command(["drive"], { env: computer.environment, input: lines.join("\n") });

  const first = await drive(`do board.fill '{"count":3000}'`, `type Draft "Hello"`, `draw Sketch "M20 60 H280"`, `goto "Row 2500"`, `style "Row 2500" color=accent`);
  expect(first).toContain("Row 2500");
  // In the middle of the window, and to the right of the text.
  await app.waitForColor(ACCENT_SURFACE, 500, 240);
  await app.withoutRestart(async () => {
    await project.publish(board("Two"));
    await waitFor("the agent to see the update", async () => (await drive(`find Two`)).includes("\nTwo") || undefined);
  });
  await app.waitForColor(ACCENT_SURFACE, 500, 240);
  const second = await drive(`type Draft "Hello again"`, `state board.draft`, `state board.line`, `goto One`);
  expect(second).toContain(`"Hello again"`);
  expect(second).toContain("280, 60");
  expect(second).toContain(`Nothing on the screen has "One"`);
}, TIMEOUT_MS);

test("agents can't reach an app that isn't opened for them", async () => {
  await using project = await TestProject.create(board("One"), { entry: "src/app.tsx" });
  await using computer = await Computer.create();
  // Whatever the environment says.
  await using app = await computer.launch(project, { DOOMED_DRIVE: "1" });
  await app.waitForColor(SURFACE, 100, 120);
  const said = await project.command(["drive", "screen"], { env: computer.environment });
  expect(said).toContain("isn't open. Waiting up to 5 seconds for it");
  expect(said).toContain("isn't open to agents. Open it with: doomed start");
}, TIMEOUT_MS);

test("a press never opens the real file dialog in a test, which gives the files itself", async () => {
  const picker = `
    import { app, feature, flag, Input, Press, Stack, Surface, Text, text } from "doomed";
    const Picker = feature("picker", {
      state: { asked: flag(), got: flag(), name: text() },
      actions: {
        ask: { run: (s) => { s.asked = true; } },
        take: { run: (s) => { s.got = true; } },
        name: { input: { name: text() }, run: (s, { name }) => { s.name = name; } },
      },
      view: (s, a) => (
        <Stack>
          <Press label="Save" selected={s.asked} chooseFiles={{ accept: [".pdf"] }} onPress={() => a.ask()} onFiles={() => a.take()} />
          <Input label="Name" value={s.name} onChange={(name) => a.name({ name })} />
          <Surface color={s.got ? "accent" : "surface"}><Text>{s.name || "Nobody"}</Text></Surface>
        </Stack>
      ),
    });
    export default app({ title: "Picker", features: [Picker], view: () => <Picker /> });
  `;
  await using project = await TestProject.create(picker, { entry: "src/app.tsx" });
  await using computer = await Computer.create();
  await using app = await computer.launch(project);
  await app.waitForColor(CONTROL, ...BUTTON);
  await app.click(...BUTTON);
  await app.waitForColor(SELECTED, ...BUTTON);
  // An open dialog would get these instead of the window.
  await app.click(...INPUT);
  await app.type("Ada");
  await waitFor("the typed name", async () => (await computer.recording(APP)).entries.some((entry: any) => entry.input?.name === "Ada") || undefined);
  await app.post({ type: "files", files: [{ name: "scan.pdf", size: 193, type: "application/pdf" }] });
  await app.waitForColor(ACCENT_SURFACE, ...BOX_END);
}, TIMEOUT_MS);
