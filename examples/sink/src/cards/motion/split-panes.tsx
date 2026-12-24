// Three panes with two handles.
import { Canvas, feature, number, SplitPane, Stack, Text } from "doomed";
import { Ends, Labeled, Panel } from "../../components/parts";

export const SplitPanes = feature("motion-split", {
  state: { left: number(82), middle: number(70) },
  actions: {
    setLeft: { input: { to: number() }, run: (s, { to }) => { s.left = to; } },
    setMiddle: { input: { to: number() }, run: (s, { to }) => { s.middle = to; } },
  },
  view: (s, a) => (
    <Panel maxWidth={312} padding="sm">
      <SplitPane
        id="design-left"
        label="Resize layers"
        size={s.left}
        min={66}
        max={110}
        onResize={(to) => a.setLeft({ to })}
        first={<Stack gap="sm"><Text size="xs" color="muted">Layers</Text><Labeled icon="frame-corners-fill" size="xs">Page</Labeled><Labeled icon="text-t-fill" size="xs">Title</Labeled><Labeled icon="image-fill" size="xs">Cover</Labeled></Stack>}
        second={
          <SplitPane
            id="design-right"
            label="Resize inspector"
            size={s.middle}
            min={44}
            max={84}
            onResize={(to) => a.setMiddle({ to })}
            first={<Canvas plain label="Page" width={s.middle} height={130} shapes={[{ box: true, x: 0, y: 0, width: s.middle, height: 130, radius: 8, color: "control" }, { box: true, x: s.middle * 0.2, y: 44, width: s.middle * 0.6, height: 42, radius: 4, color: "surface", border: "accent", borderWidth: 1.5 }]} />}
            second={<Stack gap="sm"><Text size="xs" color="muted">Inspector</Text><Ends start={<Text size="xs" color="muted">W</Text>} end={<Text size="xs" mono>1440</Text>} /><Ends start={<Text size="xs" color="muted">H</Text>} end={<Text size="xs" mono>900</Text>} /></Stack>}
          />
        }
      />
    </Panel>
  ),
});
