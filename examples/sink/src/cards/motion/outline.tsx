// A tree to put in order. Dragging to the side changes the level.
import { Canvas, feature, Icon, list, moveTreeRow, type Node, number, Press, record, Stack, Surface, Text, text, treeRowBlock } from "doomed";
import { Column } from "../../components/parts";

const NAMES: Record<string, string> = { navbar: "Navbar", logo: "Logo", search: "Search field", footer: "Footer", legal: "Legal links" };
/** How wide `indent="sm"` is. */
const INDENT = 16;
const inset = (depth: number, row: Node): Node => (depth === 0 ? row : <Stack indent="sm">{inset(depth - 1, row)}</Stack>);
const MOST_DEPTH = 2;

export const Outline = feature("motion-outline", {
  state: {
    rows: { ...list(record({ id: text(), depth: number() })), first: [{ id: "navbar", depth: 0 }, { id: "logo", depth: 1 }, { id: "search", depth: 1 }, { id: "footer", depth: 0 }, { id: "legal", depth: 1 }] },
    depth: number(0),
  },
  actions: {
    hold: { input: { id: text() }, run: (s, { id }) => { s.depth = s.rows.find((row) => row.id === id)!.depth; } },
    move: { input: { id: text(), to: number(), depth: number() }, run: (s, { id, to, depth }) => { s.rows = moveTreeRow(s.rows, id, to, depth, MOST_DEPTH); } },
  },
  checks: { "the levels have no gaps": (s) => s.rows.every((row, i) => row.depth <= (s.rows[i - 1]?.depth ?? -1) + 1) },
  view: (s, a) => (
    <Column maxWidth={260}>
      <Surface radius="md" padding="xs" border="none" shadow="md" label="Page outline" roving="vertical" a11y={{ role: "tree" }}>
        <Stack gap="none">
          {s.rows.map(({ id, depth }, at) => {
            const block = treeRowBlock(s.rows, at);
            const parent = block.length > 1;
            const go = (to: number, level: number) => {
              const next = moveTreeRow(s.rows, id, to, level, MOST_DEPTH);
              if (JSON.stringify(next) !== JSON.stringify(s.rows)) a.move({ id, to, depth: level });
            };
            return (
              <Press
                key={id}
                id={`outline-${id}`}
                label={NAMES[id]!}
                variant="ghost"
                compact
                width="fill"
                drag="y"
                a11y={{ role: "treeitem", level: depth + 1 }}
                onPress={() => { }}
                onDragStart={() => a.hold({ id })}
                onDragMove={(e) => {
                  const level = s.depth + Math.round(e.dx / INDENT);
                  const rest = s.rows.filter((row) => !block.includes(row));
                  const hit = e.over.find((other) => rest.some((row) => other.id === `outline-${row.id}`));
                  const over = hit ? rest.findIndex((row) => hit.id === `outline-${row.id}`) + (hit.ratioY > 0.5 ? 1 : 0) : at;
                  go(over, level);
                }}
                onKey={(e) => {
                  if (!e.alt) return;
                  if (e.key === "ArrowUp") go(at - 1, depth);
                  else if (e.key === "ArrowDown") go(at + 1, depth);
                  else if (e.key === "ArrowLeft") go(at, depth - 1);
                  else if (e.key === "ArrowRight") go(at, depth + 1);
                  else return;
                  return true;
                }}
              >
                {inset(
                  depth,
                  <Stack direction="row" gap="xs" align="center">
                    <Icon name="dots-six-vertical" size={12} color="muted" />
                    <Icon name={parent ? "folder-fill" : "rectangle"} color={parent ? "accent" : "muted"} />
                    <Text size="sm" weight="medium">{NAMES[id]!}</Text>
                  </Stack>,
                )}
              </Press>
            );
          })}
        </Stack>
      </Surface>
    </Column>
  ),
});
