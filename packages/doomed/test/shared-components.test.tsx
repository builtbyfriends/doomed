// Two pages can use the same component in the same place. What one page gave it must never run for the other.
import { expect, test } from "bun:test";
import { app, choice, feature, Press, Stack } from "../src";
import { AppTest } from "@doomed/ui/test";

const Tabs = ({ options, onPick }: { options: readonly string[]; onPick(option: string): void }) => (
  <Stack direction="row">{options.map((option) => <Press key={option} label={option} onPress={() => onPick(option)} />)}</Stack>
);

const VIEWS = ["list", "board"] as const;
const THEMES = ["light", "dark"] as const;

const ThreadsPage = ({ view, onView }: { view: string; onView(view: string): void }) => (
  <Stack label={`Threads as ${view}`}><Tabs options={VIEWS} onPick={onView} /></Stack>
);
const SettingsPage = ({ theme, onTheme }: { theme: string; onTheme(theme: string): void }) => (
  <Stack label={`Theme ${theme}`}><Tabs options={THEMES} onPick={onTheme} /></Stack>
);

const Pages = feature("pages", {
  state: { page: choice(["settings", "threads"]), view: choice([...VIEWS]), theme: choice([...THEMES]) },
  actions: {
    open: { input: { page: choice(["settings", "threads"]) }, run: (s, { page }) => { s.page = page; } },
    show: { input: { view: choice([...VIEWS]) }, run: (s, { view }) => { s.view = view; } },
    paint: { input: { theme: choice([...THEMES]) }, run: (s, { theme }) => { s.theme = theme; } },
  },
  view: (s, a) => (
    <Stack>
      <Press label="Settings" onPress={() => a.open({ page: "settings" })} />
      <Press label="Threads" onPress={() => a.open({ page: "threads" })} />
      {s.page === "settings"
        ? <SettingsPage theme={s.theme} onTheme={(theme) => a.paint({ theme: theme as "light" })} />
        : <ThreadsPage view={s.view} onView={(view) => a.show({ view: view as "list" })} />}
    </Stack>
  ),
});

test("a page that comes back runs its own actions, also when another page used the same component since", () => {
  const t = new AppTest(app({ title: "Pages", features: [Pages], view: () => <Pages /> }));
  for (const label of ["Threads", "Settings", "dark"]) t.press(label);
  expect(t.engine.state.pages).toMatchObject({ theme: "dark", view: "list" });
  for (const label of ["Threads", "board", "Settings", "light"]) t.press(label);
  expect(t.engine.state.pages).toMatchObject({ theme: "light", view: "board" });
});
