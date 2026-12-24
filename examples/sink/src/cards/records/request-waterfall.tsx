// The requests of a page, with a bar for the time that each one took.
import { Canvas, choice, type Drawing, feature, Icon, type KeyEvent, list, type Node, optional, Press, SegmentedControl, Stack, Surface, text, Text } from "doomed";
import { Ends } from "../../components/parts";

type Kind = "doc" | "css" | "js" | "font" | "api" | "img";
interface Request { id: string; label: string; start: number; time: number; kind: Kind; size: string; from: string; status?: number; children?: Request[] }
const REQUESTS: Request[] = [
  { id: "document", label: "dashboard", start: 0, time: 168, kind: "doc", size: "14 kB", from: "Other" },
  { id: "styles", label: "app.css", start: 176, time: 92, kind: "css", size: "9 kB", from: "dashboard" },
  {
    id: "script", label: "app.js", start: 180, time: 386, kind: "js", size: "212 kB", from: "dashboard", children: [
      { id: "charts", label: "charts.js", start: 590, time: 174, kind: "js", size: "88 kB", from: "app.js" },
      { id: "table", label: "table.js", start: 598, time: 122, kind: "js", size: "41 kB", from: "app.js" },
    ]
  },
  { id: "font", label: "geist.woff2", start: 284, time: 196, kind: "font", size: "48 kB", from: "app.css" },
  {
    id: "projects", label: "api/projects", start: 612, time: 248, kind: "api", size: "3 kB", from: "app.js", children: [
      { id: "avatar-1", label: "ada.webp", start: 872, time: 96, kind: "img", size: "6 kB", from: "app.js" },
      { id: "avatar-2", label: "linus.webp", start: 878, time: 132, kind: "img", size: "7 kB", from: "app.js", status: 304 },
    ]
  },
  { id: "usage", label: "api/usage", start: 620, time: 412, kind: "api", size: "1 kB", from: "app.js" },
  { id: "analytics", label: "insights.js", start: 1046, time: 150, kind: "js", size: "22 kB", from: "app.js" },
];
const COLORS: Record<Kind, number> = { doc: 0x4b83d9, css: 0x9b63d3, js: 0xd99a2b, font: 0xd0568f, api: 0x2f9e78, img: 0x5aa0b8 };
const WIDTH = 380;
const x = (ms: number) => (ms / 1200) * WIDTH;
const MARKS: Drawing[] = [
  { points: [x(572), 0, x(572), 22], stroke: 1, color: "info" },
  { points: [x(1032), 0, x(1032), 22], stroke: 1, color: "danger" },
];
const ofKind = (kind: string): Request[] =>
  kind === "all" ? REQUESTS : REQUESTS.flatMap((item) => {
    const children = item.children?.filter((child) => child.kind === kind);
    return item.kind === kind || children?.length ? [{ ...item, children }] : [];
  });

/** On a narrow card, the bars get what is left. */
const Line = ({ name, size, time }: { name: Node; size: string; time: Node }) => (
  <Stack direction="row" gap="sm" align="center">
    <Stack maxWidth={130} width="fill">{name}</Stack>
    <Stack maxWidth={52} width="fill"><Text size="xs" mono color="muted" align="end">{size}</Text></Stack>
    <Stack width="fill">{time}</Stack>
  </Stack>
);

export const RequestWaterfall = feature("collections-request-waterfall", {
  state: { filter: choice(["all", "js", "api", "img"]), open: { ...list(text()), first: ["script", "projects"] }, selected: { ...optional(text()), first: "usage" as string | null } },
  actions: {
    show: { input: { kind: choice(["all", "js", "api", "img"]) }, run: (s, { kind }) => { s.filter = kind; } },
    select: { input: { id: text() }, run: (s, { id }) => { s.selected = id; } },
    toggle: { input: { id: text() }, run: (s, { id }) => { s.open = s.open.includes(id) ? s.open.filter((other) => other !== id) : [...s.open, id]; } },
  },
  view: (s, a) => {
    const shown = ofKind(s.filter);
    const rows = shown.flatMap((item) => [{ item, level: 0 }, ...(s.open.includes(item.id) ? (item.children ?? []) : []).map((child) => ({ item: child, level: 1 }))]);
    const chosen = rows.find(({ item }) => item.id === s.selected)?.item;
    return (
      <Stack gap="sm">
        <Ends start={<Text size="md" weight="bold">Network</Text>} end={<SegmentedControl id="request-kind" label="Request type" value={s.filter} options={[{ value: "all", label: "All" }, { value: "js", label: "JS" }, { value: "api", label: "Fetch" }, { value: "img", label: "Img" }]} onChange={(kind) => a.show({ kind })} />} />
        <Surface padding="xs">
          <Stack gap="xs">
            <Line name={<Text size="xs" color="muted">Name</Text>} size="" time={<Canvas plain label="0 to 1,200 ms" width={WIDTH} height={16} shapes={[0, 300, 600, 900].map((ms) => ({ x: x(ms), y: 0, text: `${ms} ms`, size: "xs", color: "muted" }))} />} />
            <Stack gap="none" roving="vertical" label="Requests">
              {rows.map(({ item, level }) => {
                const more = Boolean(item.children?.length);
                const open = s.open.includes(item.id);
                const onKey = (e: KeyEvent) => {
                  if (!more || (e.key === "ArrowRight" ? open : e.key === "ArrowLeft" ? !open : true)) return;
                  a.toggle({ id: item.id });
                  return true;
                };
                return (
                  <Press key={item.id} id={`request-${item.id}`} label={`${item.label}, ${item.size}, starts at ${item.start} ms, takes ${item.time} ms`} variant="ghost" compact width="fill" color={item.id === s.selected ? "accent" : undefined} selected={item.id === s.selected} a11y={more ? { expanded: open } : undefined} onKey={onKey} onPress={() => { if (more && s.selected === item.id) a.toggle({ id: item.id }); else a.select({ id: item.id }); }}>
                    <Line
                      name={
                        <Stack direction="row" gap="xs" align="center">
                          <Canvas plain label="" width={level * 14 + 10} height={10} shapes={[{ box: true, x: level * 14 + 1, y: 1, width: 8, height: 8, radius: 2, color: COLORS[item.kind] }]} />
                          <Text size="xs" mono color="text">{item.label}</Text>
                          {more && <Icon name={open ? "caret-down" : "caret-right"} size={12} color="muted" />}
                        </Stack>
                      }
                      size={item.size}
                      time={<Canvas plain label={`${item.time} ms`} width={WIDTH} height={22} shapes={[...MARKS, { box: true, x: x(item.start), y: 6, width: x(item.time), height: 10, radius: 3, color: COLORS[item.kind] }]} />}
                    />
                  </Press>
                );
              })}
            </Stack>
          </Stack>
        </Surface>
        <Text size="xs" mono role="status">{chosen ? `${chosen.label}  ${chosen.status ?? 200}  ${chosen.kind}  ${chosen.time} ms  from ${chosen.from}` : "Select a request."}</Text>
        <Stack direction="row" gap="md">
          <Text size="xs" color="muted">{`${shown.reduce((sum, item) => sum + 1 + (item.children?.length ?? 0), 0)} requests`}</Text>
          <Text size="xs" color="info">DOMContentLoaded 572 ms</Text>
          <Text size="xs" color="danger">Load 1.03 s</Text>
        </Stack>
      </Stack>
    );
  },
});
