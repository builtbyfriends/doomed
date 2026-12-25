// The commands that agents use without a window, such as `doomed press`. Each one runs in a process of its own.
import { afterAll, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadApp, loadEntry, type LoadedApp } from "@doomed/cli/agent/load";
import { Session } from "@doomed/cli/agent/session";
import { fileNameOf, loadProject, type Project } from "@doomed/cli/project";
import { app, collection, defineSync, feature, Press, Stack, text, Text } from "../src/index";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { AppTest } from "@doomed/ui/test";

const directory = await mkdtemp(join(tmpdir(), "doomed-session-"));
const quiet = spyOn(console, "log").mockImplementation(() => {});
afterAll(async () => {
  quiet.mockRestore();
  await rm(directory, { recursive: true, force: true });
});

const sync = defineSync({
  collections: { notes: collection("notes", { title: text() }) },
  mutators: { add: { input: { id: text(), title: text() }, run: (tx, { id, title }) => void tx.notes.put({ id, title }) } },
});
const Main = feature("main", {
  sync,
  state: {},
  actions: { add: { run: (_s, _i, { mutate, uid }) => void mutate.add({ id: uid(), title: "note" }) } },
  view: (_s, a, db) => (
    <Stack>
      <Text>{`${db.notes.all().length} notes, ${db.sync.status}`}</Text>
      <Press label="Add" onPress={() => a.add()} />
    </Stack>
  ),
});
const loaded: LoadedApp = {
  app: app({ title: "Notes", sync, features: [Main], view: () => <Main /> }),
  createServer: () => createSyncServer(sync, { backend: memorySyncBackend() }),
  directory,
};
const project = { directory, config: { id: "dev.doomed.notes", name: "Notes" } } as Project;
/** What the next command starts from. */
const next = () => Session.open(project, loaded);
const store = async () => (await next()).replay().syncStore!;

test("the app stays online between commands, until a command takes it offline", async () => {
  await (await next()).reset();
  expect((await store()).online).toBe(true);
  await (await next()).run((app) => app.act("main.add", {}));
  expect((await store()).online).toBe(true);
  await (await next()).run((app) => app.setOffline());
  expect((await store()).online).toBe(false);
  await (await next()).run((app) => app.setOnline());
  expect((await store()).online).toBe(true);
});

test("a change that the server took isn't pending in the next command", async () => {
  await (await next()).reset();
  await (await next()).run((app) => app.act("main.add", {}));
  expect((await next()).pendingCount).toBe(0);

  await (await next()).run((app) => app.setOffline());
  await (await next()).run((app) => app.act("main.add", {}));
  expect((await next()).pendingCount).toBe(1);
  await (await next()).run((app) => app.setOnline());
  expect((await next()).pendingCount).toBe(0);
  expect((await next()).server.notes).toHaveLength(2);
  expect((await store()).pendingMutations()).toHaveLength(0);
});

test("a command doesn't print that the app went offline", async () => {
  await (await next()).reset();
  quiet.mockClear();
  await (await next()).run((app) => app.act("main.add", {}));
  const printed = quiet.mock.calls.flat().join("\n");
  expect(printed).toContain("main.add");
  expect(printed).not.toContain("offline");
});

test("an app that draws by itself gets an error that says so", async () => {
  await Bun.write(join(directory, "draws.ts"), "export function start() {}\n");
  expect(loadEntry(join(directory, "draws.ts"), "src/draws.ts")).rejects.toThrow("src/draws.ts exports start() and draws by itself");
});

test("every example loads, passes the audit and has a file name", async () => {
  const examples = resolve(import.meta.dir, "../../../examples");
  for (const name of ["explainer", "motion", "playground", "seven-years", "sink", "square", "vein"]) {
    const project = await loadProject(join(examples, name));
    const { app: example } = await loadApp(project);
    expect(fileNameOf(project.config)).not.toContain("/");
    new AppTest(example, undefined, { design: project.config.design }).audit();
  }
});

test("a name with slashes gives a file name", () => {
  expect(fileNameOf({ name: "DOOMED // Motion Studio" })).toBe("DOOMED Motion Studio");
  expect(fileNameOf({ name: "Launch Pad — Seven Years" })).toBe("Launch Pad — Seven Years");
  expect(fileNameOf({ name: "../.." })).toBe("App");
});
