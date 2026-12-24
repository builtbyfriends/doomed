// Panes that keep the width someone gives them.
import { Canvas, feature, number, SplitPane, Stack, Text } from "doomed";
import { Action, Column, Ends, Labeled, Panel } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const ROOM = 280;
const DEFAULT = 106;
const FOLDERS: { label: string; icon: SinkIcon; count: number }[] = [
  { label: "Inbox", icon: "tray-fill", count: 12 },
  { label: "Starred", icon: "star-fill", count: 3 },
  { label: "Sent", icon: "paper-plane-tilt-fill", count: 0 },
];

export const Split = feature("overlays-split", {
  state: { width: number(DEFAULT) },
  actions: {
    resize: { input: { to: number() }, run: (s, { to }) => { s.width = to; } },
    reset: { run: (s) => { s.width = DEFAULT; } },
  },
  view: (s, a) => (
    <Column maxWidth={310}>
      <Panel maxWidth={310} padding="sm">
        <SplitPane
          id="mail-panes"
          label="Resize folders"
          size={s.width}
          min={72}
          max={170}
          onResize={(to) => a.resize({ to })}
          first={
            <Stack gap="sm">
              {FOLDERS.map(({ label, icon, count }, i) => (
                <Ends key={label} start={<Labeled icon={icon} size="xs" weight={i === 0 ? "bold" : "regular"}>{label}</Labeled>} end={count > 0 ? <Text size="xs" color="muted">{String(count)}</Text> : undefined} />
              ))}
            </Stack>
          }
          second={
            <Stack gap="xs">
              <Labeled icon="envelope-simple" size="xs" color="muted">Ines Moreau</Labeled>
              <Text size="sm" weight="medium" truncate>Friday review moved</Text>
              <Canvas plain label="Message" width={90} height={26} shapes={[90, 82, 54].map((width, i) => ({ box: true, x: 0, y: i * 10, width, height: 5, radius: 2.5, color: "control" }))} />
            </Stack>
          }
        />
      </Panel>
      <Ends
        start={<Text size="xs" color="muted" role="status">{s.width === DEFAULT ? "Default layout" : `Saved at ${Math.round((s.width / ROOM) * 100)}%`}</Text>}
        end={<Action compact variant="ghost" icon="arrow-counter-clockwise" label="Reset the panes" says="Reset" disabled={s.width === DEFAULT} onPress={() => a.reset()} />}
      />
    </Column>
  ),
});
