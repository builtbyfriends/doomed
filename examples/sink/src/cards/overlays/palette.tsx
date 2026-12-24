// A command palette with pages, always open.
import { feature, Input, Kbd, Press, Icon, number, Stack, Surface, Text, text, choice, type KeyEvent } from "doomed";
import { Ends, Initials } from "../../components/parts";

interface Entry {
  id: string;
  label: string;
  icon?: string;
  /** A page that it opens. */
  page?: "projects" | "people";
  shortcut?: string;
  detail?: string;
  group?: string;
}
const HOME: Entry[] = [
  { id: "deploy", label: "Deploy to production", icon: "rocket-launch", shortcut: "⌥⇧D", group: "Suggested" },
  { id: "rollback", label: "Roll back last deploy", icon: "arrow-counter-clockwise", shortcut: "⌥⇧R", group: "Suggested" },
  { id: "logs", label: "Tail production logs", icon: "terminal-window", group: "Suggested" },
  { id: "projects", label: "Switch project…", icon: "folder", page: "projects", detail: "4", group: "Navigate" },
  { id: "people", label: "Assign ENG-506 to…", icon: "users", page: "people", group: "Navigate" },
  { id: "invoices", label: "Open invoices", icon: "credit-card", group: "Navigate" },
  { id: "invite", label: "Invite to workspace", icon: "user-plus", group: "Navigate" },
];
const BACK: Entry = { id: "back", label: "Go back", icon: "arrow-left" };
const PAGES: Record<string, Entry[]> = {
  "": HOME,
  projects: [
    { id: "atlas-api", label: "atlas-api", icon: "folder", detail: "Go · iad1" },
    { id: "web-dashboard", label: "web-dashboard", icon: "folder", detail: "Next.js · edge" },
    { id: "billing-worker", label: "billing-worker", icon: "folder", detail: "Rust · queue" },
    { id: "docs-site", label: "docs-site", icon: "folder", detail: "Astro · static" },
    BACK,
  ],
  people: [
    { id: "Priya Raman", label: "Priya Raman", detail: "Backend" },
    { id: "Tomás Ortega", label: "Tomás Ortega", detail: "Payments" },
    { id: "Mei Lin", label: "Mei Lin", detail: "Design systems" },
    BACK,
  ],
};
const TITLES: Record<string, string> = { projects: "Projects", people: "Assign" };
const RESULTS: Record<string, string> = {
  deploy: "Live on production in 38s",
  rollback: "Rolled back to build 2207",
  logs: "Streaming logs from 6 regions",
  invoices: "Opened 3 unpaid invoices",
  invite: "Invite link copied",
  vercel: "▲ Ready. Deployed to production in 0.9s",
};

function find(page: string, query: string): Entry[] {
  const typed = query.trim().toLowerCase();
  const found = PAGES[page]!.filter(({ label }) => label.toLowerCase().includes(typed));
  return !page && typed.length >= 3 && "vercel".startsWith(typed) ? [...found, { id: "vercel", label: "▲  vercel --prod" }] : found;
}

export const Palette = feature("overlays-palette", {
  state: { query: text(""), page: choice(["", "projects", "people"]), at: number(0), result: text(""), waits: text("") },
  actions: {
    search: { input: { to: text() }, run: (s, { to }) => { s.query = to; s.at = 0; } },
    move: { input: { by: number() }, run: (s, { by }) => { const count = find(s.page, s.query).length; if (count) s.at = (s.at + by + count) % count; } },
    back: { run: (s) => { s.page = ""; s.query = ""; s.at = 0; } },
    run: {
      input: { id: text() },
      run: (s, { id }, { ui }) => {
        const entry = find(s.page, s.query).find((other) => other.id === id);
        if (!entry) return;
        if (entry.page || id === "back") s.page = entry.page ?? "";
        else if (s.page) {
          s.result = s.page === "projects" ? `Switched to ${id}` : `ENG-506 assigned to ${id}`;
          s.page = "";
        } else if (id === "deploy" || id === "vercel") {
          s.waits = id;
          s.result = id === "deploy" ? "Deploying…" : "Building on ▲…";
        } else s.result = RESULTS[id] ?? id;
        s.query = "";
        s.at = 0;
        ui.focus("Search commands");
      },
    },
  },
  timers: { work: { every: (s) => (s.waits ? 1200 : null), run: (s) => { s.result = RESULTS[s.waits]!; s.waits = ""; } } },
  view: (s, a) => {
    const found = find(s.page, s.query);
    const onKey = (e: KeyEvent) => {
      if (e.key === "ArrowDown") a.move({ by: 1 });
      else if (e.key === "ArrowUp") a.move({ by: -1 });
      else if (e.key === "Backspace" && !s.query && s.page) a.back();
      else if (e.key === "Escape" && s.page) a.back();
      else return;
      return true;
    };
    return (
      <Stack align="center">
        <Stack maxWidth={520} width="fill">
          <Surface radius="lg" padding="sm" shadow="md" label="Commands" onKey={onKey}>
            <Stack gap="xs">
              <Stack direction="row" gap="xs" align="center">
                <Icon name="magnifying-glass" color="muted" />
                {s.page && <Surface color="control" border="none" radius="sm" padding="xs"><Text size="xs">{TITLES[s.page]}</Text></Surface>}
                <Input label="Search commands" variant="plain" width="fill" placeholder={s.page ? "Filter…" : "Type a command or search…"} value={s.query} onChange={(to) => a.search({ to })} onSubmit={() => { if (found[s.at]) a.run({ id: found[s.at]!.id }); }} />
              </Stack>
              {found.length === 0 && <Text size="sm" color="muted" align="center">Nothing matches that.</Text>}
              <Stack gap="none" roving="vertical" label="Results">
                {found.flatMap((entry, i) => [
                  entry.group && entry.group !== found[i - 1]?.group && <Text key={entry.group} size="xs" color="muted">{entry.group}</Text>,
                  <Press key={entry.id} id={`command-${entry.id}`} label={entry.label} variant="ghost" width="fill" selected={i === s.at} onPress={() => a.run({ id: entry.id })}>
                    <Ends
                      start={
                        <Stack direction="row" gap="sm" align="center">
                          {entry.icon ? <Icon name={entry.icon} color="muted" /> : s.page === "people" && <Initials of={entry.label} size={22} />}
                          <Text size="sm">{entry.label}</Text>
                        </Stack>
                      }
                      end={
                        <Stack direction="row" gap="xs" align="center">
                          {entry.detail && <Text size="xs" color="muted">{entry.detail}</Text>}
                          {entry.shortcut && <Kbd>{entry.shortcut}</Kbd>}
                          {entry.page && <Icon name="caret-right" size={12} color="muted" />}
                        </Stack>
                      }
                    />
                  </Press>,
                ])}
              </Stack>
              <Ends start={<Text size="xs" color={s.waits ? "muted" : "success"} role="status">{s.result || " "}</Text>} end={<Text size="xs" color="muted">{s.page ? "↵ Run   ⌫ Back" : "↵ Run"}</Text>} />
            </Stack>
          </Surface>
        </Stack>
      </Stack>
    );
  },
});
