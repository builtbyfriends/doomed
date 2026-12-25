// A sidebar with an edge to drag. Under its smallest width it resists, and then it closes.
import { Canvas, feature, IconButton, number, Press, Stack, Surface, Text, type Drawing } from "doomed";
import { Ends } from "../../components/parts";
import { glyph, type SinkIcon } from "../../icons";

const PLACES: { label: string; icon: SinkIcon; count: number }[] = [{ label: "All notes", icon: "note-pencil", count: 24 }, { label: "Field logs", icon: "notebook", count: 9 }, { label: "Specimens", icon: "images", count: 31 }, { label: "Site maps", icon: "map-trifold", count: 4 }];
const COUNTS = [3, 4, 4, 6, 8, 7, 11, 12, 14];
const TEAL = 0x0e7f93;
const HEIGHT = 560;

const isPhone = (room: number): boolean => room < 440;
/** How narrow and wide the sidebar gets. On a phone, the note needs half of the room. */
const limits = (room: number): { min: number; max: number } => (isPhone(room) ? { min: 132, max: Math.max(132, Math.round(room / 2)) } : { min: 168, max: 300 });

/** Under the smallest width, the edge stays near 0 or near the smallest width, whichever is closer. */
function edge(at: number, { min, max }: { min: number; max: number }): { width: number; landing: number } {
  if (at >= min) return { width: Math.min(max, Math.round(at)), landing: -1 };
  const part = Math.max(0, at) / min;
  const eased = part < 0.5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2;
  return { width: Math.round(eased * min), landing: part < 0.5 ? 0 : min };
}

export const SidebarDemo = feature("drag-sidebar", {
  state: { width: number(216), opened: number(216), draft: number(-1), landing: number(-1), room: number(600) },
  actions: {
    fit: { input: { room: number() }, run: (s, { room }) => {
      s.room = room;
      if (s.width) s.width = fitted(s);
    } },
    drag: { input: { by: number() }, run: (s, { by }) => { const next = edge(s.width + by, limits(s.room)); s.draft = next.width; s.landing = next.landing; } },
    drop: { run: (s) => { if (s.draft >= 0) set(s, s.landing >= 0 ? s.landing : s.draft); s.draft = s.landing = -1; } },
    cancel: { run: (s) => { s.draft = s.landing = -1; } },
    set: { input: { to: number() }, run: (s, { to }) => set(s, to) },
    toggle: { run: (s) => set(s, s.width ? 0 : fitted(s)) },
  },
  checks: { "it's closed or wide enough": (s) => s.width === 0 || (s.width >= limits(s.room).min && s.width <= limits(s.room).max) },
  view: (s, a) => {
    const { min, max } = limits(s.room);
    const shown = s.draft >= 0 ? s.draft : s.width;
    const hint = s.landing === 0 ? "Release to collapse" : s.landing > 0 ? `Release to ${s.width ? "rest" : "open"} at ${min} px` : s.draft >= 0 ? `${shown} px` : s.width ? "Drag the edge, or press Enter on it" : "Drag the edge right to open";
    const right = Math.max(min, shown);
    const nav: Drawing[] = [
      { box: true, x: 0, y: 0, width: right, height: HEIGHT, color: "surfaceHigh" },
      { box: true, x: 12, y: 14, width: 26, height: 26, radius: 8, color: TEAL },
      ...glyph("waves-fill", 17, 19, 16, 0xffffff),
      { x: 46, y: 18, text: "Cove survey", size: "sm", bold: true, color: "text" },
      ...PLACES.flatMap(({ label, icon, count }, i): Drawing[] => {
        const y = 58 + i * 34;
        return [...(i === 1 ? [{ box: true as const, x: 8, y, width: right - 16, height: 30, radius: 8, color: "surface" as const, border: "border" as const }] : []), ...glyph(icon, 17, y + 7, 16, i === 1 ? TEAL : "muted"), { x: 42, y: y + 6, text: label, size: "sm", bold: i === 1 && "medium", color: "text" }, { x: right - 18, y: y + 7, text: String(count), size: "xs", align: "end", color: "muted" }];
      }),
    ];
    return (
      <Surface radius="md" border="default" padding="none" label="Notebook">
        <Stack direction="row" gap="none" onSize={({ width }) => { if (width !== s.room) a.fit({ room: width }); }}>
          {shown > 0 && <Canvas label="Cove survey: All notes 24, Field logs 9, Specimens 31, Site maps 4" width={shown} height={HEIGHT} shapes={nav} />}
          <Press
            id="sidebar-edge"
            label="Resize sidebar"
            variant="ghost"
            flush
            cursor="ew-resize"
            dragSlop={0}
            a11y={{ role: "slider", valueMin: 0, valueMax: max, valueNow: shown }}
            onPress={() => { }}
            onDragMove={(e) => { if (e.dx || s.draft >= 0) a.drag({ by: e.dx }); }}
            onDragEnd={(e) => { if (e.cancelled) a.cancel(); else a.drop(); }}
            onKey={(e) => {
              const by = e.shift ? 48 : 16;
              const to = { Enter: s.width ? 0 : fitted(s), ArrowLeft: s.width - by < min ? 0 : s.width - by, ArrowRight: s.width ? Math.min(max, s.width + by) : min, Home: 0, End: max }[e.key];
              if (to === undefined) return;
              a.set({ to });
              return true;
            }}
          >
            <Canvas plain label="" width={16} height={HEIGHT} shapes={[...(shown ? [{ box: true as const, x: 0, y: 0, width: 1, height: HEIGHT, color: "border" as const }] : []), { box: true, x: 5, y: HEIGHT / 2 - 20, width: 4, height: 40, radius: 2, color: s.draft >= 0 ? "accent" : "borderStrong" }]} />
          </Press>
          <Stack width="fill">
            <Surface padding="md" radius="none" border="none" color="surface">
              <Stack gap="md">
                <Ends
                  start={<Stack direction="row" gap="xs" align="center"><IconButton icon="sidebar-simple" label={s.width ? "Hide sidebar" : "Show sidebar"} onPress={() => a.toggle()} />{!isPhone(s.room) && <Text size="sm" weight="medium">Field logs</Text>}</Stack>}
                  end={<Text size="xs" mono color="muted">{shown ? `${shown} px` : "Hidden"}</Text>}
                />
                <Stack gap="xs">
                  <Text size="xs" mono color="muted">Nov 3 · Low tide 06:42</Text>
                  <Text size={isPhone(s.room) ? "md" : "lg"} serif>Ochre sea stars return</Text>
                  <Text size={isPhone(s.room) ? "sm" : "md"}>Fourteen adults on the north ledge of transect B, up from three in March. Most sit just under the kelp line, out of the afternoon sun.</Text>
                </Stack>
                <Canvas plain label="Adults counted, March to November" width={300} height={96} shapes={COUNTS.map((count, i): Drawing => ({ box: true, x: i * 31, y: 96 - (count / 14) * 92, width: 25, height: (count / 14) * 92, radius: 3, color: TEAL, alpha: i === 8 ? 1 : 0.32 }))} />
                <Text size="xs" color="muted">Adults counted, March to November</Text>
                <Stack align="center"><Surface color="surfaceHigh" border="none" radius="full" padding="xs"><Text size="xs" color={s.landing === 0 ? "danger" : s.draft >= 0 ? "accent" : "muted"} role="status">{hint}</Text></Surface></Stack>
              </Stack>
            </Surface>
          </Stack>
        </Stack>
      </Surface>
    );
  },
});

/** As wide as it was last, if there's room. */
function fitted({ opened, room }: { opened: number; room: number }): number {
  const { min, max } = limits(room);
  return Math.max(min, Math.min(max, opened));
}

function set(s: { width: number; opened: number; room: number }, to: number): void {
  // Opened again on a phone, it's still as wide as before on a larger screen.
  if (to && to !== fitted(s)) s.opened = to;
  s.width = to;
}
