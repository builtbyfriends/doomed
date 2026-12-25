// Three panes with two handles.
import { Canvas, feature, number, SplitPane, Stack, Surface, Text } from "doomed";
import { Labeled, Panel } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const plainLayer = (icon: SinkIcon, name: string) => <Surface border="none" padding="xs"><Labeled icon={icon} size="xs">{name}</Labeled></Surface>;
const side = (name: string, pixels: string) => <Surface color="control" border="none" radius="sm" padding="xs"><Stack direction="row" gap="xs"><Text size="xs" color="muted">{name}</Text><Text size="xs" mono>{pixels}</Text></Stack></Surface>;

export const SplitPanes = feature("motion-split", {
  state: { left: number(76), middle: number(62) },
  actions: {
    setLeft: { input: { to: number() }, run: (s, { to }) => { s.left = to; } },
    setMiddle: { input: { to: number() }, run: (s, { to }) => { s.middle = to; } },
  },
  view: (s, a) => (
    <Panel maxWidth={312} padding="md">
      <SplitPane
        id="design-left"
        label="Resize layers"
        size={s.left}
        min={66}
        max={110}
        onResize={(to) => a.setLeft({ to })}
        first={<Stack gap="xs"><Text size="xs" weight="bold" color="muted">Layers</Text><Surface color="accent" border="none" radius="sm" padding="xs"><Labeled icon="frame-corners-fill" size="xs">Page</Labeled></Surface>{plainLayer("text-t-fill", "Title")}{plainLayer("image-fill", "Cover")}</Stack>}
        second={
          <SplitPane
            id="design-right"
            label="Resize inspector"
            size={s.middle}
            min={44}
            max={84}
            onResize={(to) => a.setMiddle({ to })}
            first={<Canvas plain label="Page" width={s.middle} height={130} shapes={[{ box: true, x: 0, y: 0, width: s.middle, height: 130, radius: 8, color: "control" }, { box: true, x: s.middle * 0.2, y: 44, width: s.middle * 0.6, height: 42, radius: 4, color: "surface", border: "accent", borderWidth: 1.5 }]} />}
            second={<Stack gap="xs"><Text size="xs" weight="bold" color="muted">Inspector</Text>{side("W", "1440")}{side("H", "900")}</Stack>}
          />
        }
      />
    </Panel>
  ),
});
