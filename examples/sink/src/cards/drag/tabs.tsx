// Tabs to put in order.
import { feature, Kbd, list, Press, reorderByDrag, reorderKey, Stack, Surface, Text, text } from "doomed";
import { Ends, Labeled } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const FILES: Record<string, { name: string; icon: SinkIcon; path: string; line: string }> = {
  button: { name: "Button.tsx", icon: "file-tsx-fill", path: "src/components", line: 'export function Button({ tone = "neutral" }) {' },
  tokens: { name: "tokens.css", icon: "file-css-fill", path: "src/styles", line: "--radius-control: 10px;" },
  changelog: { name: "CHANGES.md", icon: "file-md-fill", path: "docs", line: "## 2.4.0 · Focus rings follow the accent" },
  index: { name: "index.ts", icon: "file-ts-fill", path: "src", line: 'export { Button } from "./components/Button"' },
  tsconfig: { name: "tsconfig.json", icon: "brackets-curly-fill", path: "app", line: '"moduleResolution": "bundler",' },
};

export const TabsDemo = feature("drag-tabs", {
  state: { order: { ...list(text()), first: Object.keys(FILES) }, selected: text("button") },
  actions: {
    select: { input: { id: text() }, run: (s, { id }) => { s.selected = id; } },
    reorder: { input: { order: list(text()) }, run: (s, { order }) => { s.order = order; } },
  },
  checks: { "no tab is lost": (s) => new Set(s.order).size === 5 },
  view: (s, a) => {
    const file = FILES[s.selected]!;
    return (
      <Stack gap="xs">
        <Surface color="control" border="none" padding="xs" radius="sm">
          <Stack direction="row" gap="none" roving="horizontal" active={`file-${s.selected}`} label="Open files" a11y={{ role: "tablist" }}>
            {s.order.map((id) => (
              <Press
                key={id}
                id={`file-${id}`}
                label={FILES[id]!.name}
                compact
                variant={id === s.selected ? "outline" : "ghost"}
                drag="x"
                a11y={{ role: "tab", checked: id === s.selected }}
                onPress={() => a.select({ id })}
                onDragMove={(e) => { const order = reorderByDrag(s.order, id, e.over, { prefix: "file-", axis: "x" }); if (order.join() !== s.order.join()) a.reorder({ order }); }}
                onKey={(e) => {
                  const at = s.order.indexOf(id);
                  const moved = e.alt && reorderKey(s.order, at, e.key, true);
                  if (moved) { a.reorder({ order: moved.items }); return true; }
                  const next = s.order[at + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 9)];
                  if (!next) return;
                  a.select({ id: next });
                  return true;
                }}
              >
                <Labeled icon={FILES[id]!.icon} size="xs" tint={id === s.selected ? "accent" : "muted"}>{FILES[id]!.name}</Labeled>
              </Press>
            ))}
          </Stack>
        </Surface>
        <Surface border="none" shadow="sm" padding="sm" label={file.name}>
          <Stack gap="sm">
            <Ends start={<Labeled icon={file.icon} size="xs" mono color="muted" tint="accent">{`${file.path} / ${file.name}`}</Labeled>} end={<Text size="xs" color="muted">{`Tab ${s.order.indexOf(s.selected) + 1} of 5`}</Text>} />
            <Stack direction="row" gap="md"><Text size="sm" mono color="muted">1</Text><Text size="sm" mono>{code(file.line)}</Text></Stack>
          </Stack>
        </Surface>
        <Stack direction="row" gap="xs" align="center"><Kbd>⌥</Kbd><Kbd>←</Kbd><Kbd>→</Kbd><Text size="xs" color="muted">moves the focused tab</Text></Stack>
      </Stack>
    );
  },
});

/** Its words and strings in the colors of code. */
function code(line: string) {
  return line.split(/("[^"]*"|\b(?:export|function|import|from|const)\b)/).filter(Boolean).map((part, i) => (
    <Text key={i} color={part.startsWith('"') ? "string" : /^(export|function|import|from|const)$/.test(part) ? "keyword" : "text"}>{part}</Text>
  ));
}
