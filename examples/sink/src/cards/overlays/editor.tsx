// A menu bar with settings that change the editor below it.
import { Canvas, choice, feature, flag, Menubar, Stack, Text, text } from "doomed";
import { Column, Ends, Row, Rows } from "../../components/parts";

const CODE = [
  "export async function GET(req: Request, { params }: Ctx) {",
  "  const project = await db.project.findUnique({ where: { slug: params.slug } })",
  "  if (!project) return notFound()",
  '  return Response.json(project, { headers: cache("5m") })',
];

export const Editor = feature("overlays-menubar", {
  state: { minimap: flag(true), wrap: flag(false), numbers: flag(true), density: choice(["comfortable", "compact"]), last: text("route.ts") },
  actions: {
    toggle: { input: { what: choice(["minimap", "wrap", "numbers"]) }, run: (s, { what }) => { s[what] = !s[what]; } },
    setDensity: { input: { to: choice(["comfortable", "compact"]) }, run: (s, { to }) => { s.density = to; } },
    say: { input: { to: text() }, run: (s, { to }) => { s.last = to; } },
  },
  view: (s, a) => {
    const item = (id: string, label: string, says: string, shortcut?: string) => ({ id, label, shortcut, onSelect: () => a.say({ to: says }) });
    const setting = (what: "minimap" | "wrap" | "numbers", label: string) => ({ id: what, label, checked: s[what], onSelect: () => a.toggle({ what }) });
    const density = (to: "comfortable" | "compact", label: string) => ({ id: to, label, checked: s.density === to, onSelect: () => a.setDensity({ to }) });
    return (
      <Column maxWidth={560}>
        <Rows>
          <Row padding="xs"><Ends
            start={
              <Stack direction="row" gap="sm" align="center">
                <Text size="sm" weight="bold">relay</Text>
                <Menubar
                  id="editor-menu"
                  label="Editor"
                  menus={[
                    { id: "file", label: "File", items: [item("new-file", "New file", "New file", "⌘N"), { heading: "Open recent" }, item("recent-routes", "api/projects.ts", "Opened api/projects.ts"), item("recent-app", "web/layout.tsx", "Opened web/layout.tsx"), item("recent-tf", "infra/main.tf", "Opened infra/main.tf"), { divider: true }, item("save", "Save", "Saved route.ts", "⌘S")] },
                    { id: "edit", label: "Edit", items: [item("undo", "Undo", "Undid change", "⌘Z"), item("redo", "Redo", "Redid change", "⇧⌘Z"), { divider: true }, item("find", "Find in project", "Searching project", "⇧⌘F")] },
                    { id: "view", label: "View", items: [setting("minimap", "Minimap"), setting("wrap", "Word wrap"), setting("numbers", "Line numbers"), { divider: true }, { heading: "Density" }, density("compact", "Compact"), density("comfortable", "Comfortable")] },
                    { id: "deploy", label: "Deploy", items: [item("staging", "Ship to staging", "Shipping to staging"), item("release", "Release to everyone", "Releasing to everyone"), { divider: true }, item("revert", "Revert last release…", "Reverted to 1.8.3")] },
                  ]}
                />
              </Stack>
            }
            end={<Text size="xs" color="muted" role="status">{s.last}</Text>}
          /></Row>
          <Row><Stack direction="row" gap="md">
            <Stack width="fill" gap={s.density === "compact" ? "none" : "xs"}>
              {CODE.map((line, i) => (
                <Stack key={i} direction="row" gap="sm">
                  {s.numbers && <Text size="xs" mono color="muted">{String(i + 1)}</Text>}
                  <Stack width="fill"><Text size="xs" mono truncate={!s.wrap}>{line.replace(/^ +/, (gap) => "\u00a0".repeat(gap.length))}</Text></Stack>
                </Stack>
              ))}
            </Stack>
            {s.minimap && <Canvas plain label="Minimap" width={60} height={56} shapes={[86, 100, 44, 78, 30, 62, 92, 50].map((part, i) => ({ box: true, x: 0, y: i * 7, width: part * 0.6, height: 3, radius: 1.5, color: "borderStrong" }))} />}
          </Stack></Row>
        </Rows>
      </Column>
    );
  },
});
