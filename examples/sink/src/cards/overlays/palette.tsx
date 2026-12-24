// A command palette with pages, always open.
import { Avatar, CommandPalette, feature, Stack, Text, text, type CommandItem } from "doomed";
import { Ends, Keycap } from "../../components/parts";

const PROJECTS = [["atlas-api", "Go · iad1"], ["web-dashboard", "Next.js · edge"], ["billing-worker", "Rust · queue"], ["docs-site", "Astro · static"]] as const;
const PEOPLE = [["Priya Raman", "Backend"], ["Tomás Ortega", "Payments"], ["Mei Lin", "Design systems"]] as const;
const RESULTS: Record<string, string> = {
  deploy: "Live on production in 38s",
  rollback: "Rolled back to build 2207",
  logs: "Streaming logs from 6 regions",
  invoices: "Opened 3 unpaid invoices",
  invite: "Invite link copied",
  vercel: "▲ Ready. Deployed to production in 0.9s",
};
const WAITS: Record<string, string> = { deploy: "Deploying…", vercel: "Building on ▲…" };

export const Palette = feature("overlays-palette", {
  state: { result: text(""), waits: text("") },
  actions: {
    run: {
      input: { id: text() },
      run: (s, { id }) => {
        s.waits = WAITS[id] ? id : "";
        s.result = WAITS[id] ?? RESULTS[id] ?? id;
      },
    },
  },
  timers: { work: { every: (s) => (s.waits ? 1200 : null), run: (s) => { s.result = RESULTS[s.waits]!; s.waits = ""; } } },
  view: (s, a) => {
    const command = (id: string, label: string, icon: string, shortcut?: string): CommandItem => ({ id, label, icon, shortcut, onSelect: () => a.run({ id }) });
    const projects = PROJECTS.map(([name, detail]) => ({ id: name, label: name, icon: "folder", detail, onSelect: () => a.run({ id: `Switched to ${name}` }) }));
    const people = PEOPLE.map(([name, detail]) => ({ id: name, label: name, detail, picture: <Avatar color="control" name={name} size={22} />, onSelect: () => a.run({ id: `ENG-506 assigned to ${name}` }) }));
    return (
      <Stack align="center">
        <Stack maxWidth={520} width="fill">
          <CommandPalette
            id="command"
            inline
            label="Commands"
            inputLabel="Search commands"
            placeholder="Type a command or search…"
            groups={[
              {
                heading: "Suggested",
                items: [command("deploy", "Deploy to production", "rocket-launch", "⌥⇧D"), command("rollback", "Roll back last deploy", "arrow-counter-clockwise", "⌥⇧R"), command("logs", "Tail production logs", "terminal-window")],
              },
              {
                heading: "Navigate",
                items: [
                  { id: "projects", label: "Switch project…", icon: "folder", detail: "4", page: { title: "Projects", groups: [{ items: projects }] } },
                  { id: "people", label: "Assign ENG-506 to…", icon: "users", page: { title: "Assign", groups: [{ items: people }] } },
                  command("invoices", "Open invoices", "credit-card"),
                  command("invite", "Invite to workspace", "user-plus"),
                ],
              },
            ]}
            extraItems={(query, page) => (!page && query.length >= 3 && "vercel".startsWith(query.toLowerCase()) ? [command("vercel", "▲  vercel --prod", "rocket-launch")] : [])}
            status={<Ends start={<Text size="xs" color={s.waits ? "muted" : "success"} role="status">{s.result || " "}</Text>} end={<Stack direction="row" gap="xs" align="center"><Keycap>↵</Keycap><Text size="xs" color="muted">Run</Text></Stack>} />}
          />
        </Stack>
      </Stack>
    );
  },
});
