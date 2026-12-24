// Colors to put in order. Shift-click picks more, and they move together.
import { Canvas, feature, Grid, list, Press, reorderByDrag, Stack, Text, text } from "doomed";
import { Column, Ends } from "../../components/parts";

const COLORS: Record<string, number> = { terracotta: 0xb9633f, sand: 0xe3cfa4, olive: 0x7d8a45, pine: 0x2f5a47, lagoon: 0x2f9ba3, denim: 0x3d5f93, charcoal: 0x2c2e33, blush: 0xedb9b4 };

export const SwatchGrid = feature("motion-palette", {
  state: { order: { ...list(text()), first: Object.keys(COLORS) }, selected: { ...list(text()), first: ["olive", "lagoon"] }, from: text("lagoon") },
  actions: {
    pick: {
      input: { id: text(), how: text() },
      run: (s, { id, how }) => {
        if (how === "range") {
          const [from, to] = [s.order.indexOf(s.from), s.order.indexOf(id)].sort((a, b) => a - b) as [number, number];
          s.selected = s.order.slice(from, to + 1);
          return;
        }
        s.selected = how === "toggle" ? (s.selected.includes(id) ? s.selected.filter((other) => other !== id) : [...s.selected, id]) : [id];
        s.from = id;
      },
    },
    hold: { input: { id: text() }, run: (s, { id }) => { if (!s.selected.includes(id)) s.selected = [id]; s.from = id; } },
    /** Puts the held one where the pointer is, and the other selected ones around it. */
    drag: {
      input: { id: text(), order: list(text()) },
      run: (s, { id, order }) => {
        const group = s.order.filter((other) => s.selected.includes(other));
        const rest = order.filter((other) => !group.includes(other));
        const at = order.slice(0, order.indexOf(id)).filter((other) => !group.includes(other)).length;
        s.order = [...rest.slice(0, at), ...group, ...rest.slice(at)];
      },
    },
    nudge: { input: { id: text(), by: text() }, run: (s, { id, by }) => { const at = s.order.indexOf(id); const to = Math.max(0, Math.min(s.order.length - 1, at + Number(by))); s.order.splice(to, 0, ...s.order.splice(at, 1)); } },
  },
  checks: { "no color is lost": (s) => new Set(s.order).size === Object.keys(COLORS).length },
  view: (s, a) => (
    <Column maxWidth={264}>
      <Ends start={<Text size="sm" weight="medium">Brand palette</Text>} end={<Text size="xs" color="muted" role="status">{s.selected.length ? `${s.selected.length} selected` : "Shift-click to pick more"}</Text>} />
      <Grid columns={4} gap="xs" roving="both" label="Brand palette" a11y={{ role: "listbox" }}>
        {s.order.map((id) => {
          const on = s.selected.includes(id);
          return (
            <Press
              key={id}
              id={`color-${id}`}
              label={id}
              variant="ghost"
              compact
              drag="both"
              a11y={{ role: "option", checked: on }}
              onPress={(e) => a.pick({ id, how: e?.shift ? "range" : e?.mod ? "toggle" : "one" })}
              onDragStart={() => a.hold({ id })}
              onDragMove={(e) => {
                const order = reorderByDrag(s.order, id, e.over, { prefix: "color-", axis: "x" });
                if (order.join() !== s.order.join()) a.drag({ id, order });
              }}
              onKey={(e) => {
                const by = { ArrowLeft: "-1", ArrowRight: "1", ArrowUp: "-4", ArrowDown: "4" }[e.key];
                if (!by || !e.alt) return;
                a.nudge({ id, by });
                return true;
              }}
            >
              <Canvas plain label={id} width={44} height={44} shapes={[{ box: true, x: 2, y: 2, width: 40, height: 40, radius: 10, color: COLORS[id]! }, ...(on ? [{ box: true as const, x: 0, y: 0, width: 44, height: 44, radius: 12, color: COLORS[id]!, alpha: 0.35, border: "text" as const, borderWidth: 2 }] : [])]} />
            </Press>
          );
        })}
      </Grid>
      <Stack gap="none"><Text size="xs" color="muted">Drag, or Alt and an arrow</Text></Stack>
    </Column>
  ),
});
