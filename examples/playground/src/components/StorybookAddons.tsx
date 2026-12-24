// Bottom Storybook Addons Dock: Controls knobs, live Actions log, and A11y & Docs JSX panel.
import { Choice, Kbd, Press, Scroll, Stack, Surface, Switch, Tabs, Text } from "doomed";
import type { StoryMeta } from "../stories/catalog";

export interface StorybookAddonsProps {
  activeStory: StoryMeta;
  disabled: boolean;
  multi: boolean;
  orientation: string;
  tone: string;
  actionLog: readonly string[];
  copiedNotice: string;
  onSetDisabled: (v: boolean) => void;
  onSetMulti: (v: boolean) => void;
  onSetOrientation: (v: string) => void;
  onSetTone: (v: string) => void;
  onResetKnobs: () => void;
  onClearLog: () => void;
  onCopyCode: (code: string) => void;
}

export function StorybookAddons(p: StorybookAddonsProps) {
  return (
    <Surface color="surface" radius="md" padding="sm" shadow="sm" label="Storybook Addons">
      <Tabs
        id="sb-addons"
        label="Addons"
        defaultValue="controls"
        items={[
          {
            id: "controls",
            label: "Controls",
            content: (
              <Stack direction="row" gap="md" align="center">
                <Switch id="knob-disabled" label="Disabled" checked={p.disabled} onChange={p.onSetDisabled} />
                <Switch id="knob-multi" label="Multi / Loop" checked={p.multi} onChange={p.onSetMulti} />
                <Choice label="Orientation" value={p.orientation} options={["horizontal", "vertical"]} onChange={p.onSetOrientation} />
                <Choice label="Tone" value={p.tone} options={["accent", "info", "success", "warning", "danger"]} onChange={p.onSetTone} />
                <Press id="knob-reset" label="Reset Knobs" compact variant="outline" onPress={p.onResetKnobs} />
              </Stack>
            ),
          },
          {
            id: "actions",
            label: `Actions (${p.actionLog.length})`,
            content: (
              <Stack gap="xs">
                <Stack
                  direction="row"
                  align="center"
                  start={<Text size="xs" color="muted">Live callbacks emitted by the active canvas</Text>}
                  end={<Press id="sb-clear-log" label="Clear Actions" compact variant="ghost" disabled={p.actionLog.length === 0} onPress={p.onClearLog} />}
                />
                {p.actionLog.length === 0 ? (
                  <Text size="xs" color="muted">Interact with the component above to inspect live action callbacks.</Text>
                ) : (
                  <Scroll id="sb-action-scroll" label="Action Events" maxHeight={110} gap="xs">
                    {p.actionLog.map((line, idx) => (
                      <Text key={`${idx}-${line}`} size="xs" mono>{line}</Text>
                    ))}
                  </Scroll>
                )}
              </Stack>
            ),
          },
          {
            id: "docs",
            label: "A11y & Docs",
            content: (
              <Stack gap="xs">
                <Stack
                  direction="row"
                  gap="sm"
                  align="center"
                  start={
                    <Stack direction="row" gap="xs" align="center">
                      <Text size="xs" weight="bold">Keyboard:</Text>
                      {p.activeStory.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </Stack>
                  }
                  end={
                    <Stack direction="row" gap="xs" align="center">
                      {p.copiedNotice ? <Text size="xs" color="success">{p.copiedNotice}</Text> : null}
                      <Press id="sb-copy-jsx" label="Copy JSX" compact variant="outline" onPress={() => p.onCopyCode(p.activeStory.code)} />
                    </Stack>
                  }
                />
                <Surface color="surfaceLow" padding="xs" radius="sm">
                  <Text size="xs" mono>{p.activeStory.code}</Text>
                </Surface>
              </Stack>
            ),
          },
        ]}
      />
    </Surface>
  );
}
