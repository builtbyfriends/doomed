// A toolbar whose buttons say their shortcut. J, K and V work while the focus is on the card.
import { Canvas, feature, IconButton, list, number, Stack, Surface, Text, Toolbar, Tooltip, type KeyEvent } from "doomed";
import { Column, Ends } from "../../components/parts";

const FILES = [
  { path: "src/api/handlers.ts", added: 24, removed: 9 },
  { path: "src/lib/ratelimit.ts", added: 61, removed: 0 },
  { path: "test/ratelimit.test.ts", added: 38, removed: 2 },
  { path: "package.json", added: 1, removed: 1 },
];

export const DiffToolbar = feature("overlays-review", {
  state: { at: number(0), viewed: list(number()) },
  actions: {
    step: { input: { by: number() }, run: (s, { by }) => { s.at = Math.max(0, Math.min(FILES.length - 1, s.at + by)); } },
    toggle: { run: (s) => { s.viewed = s.viewed.includes(s.at) ? s.viewed.filter((i) => i !== s.at) : [...s.viewed, s.at]; } },
  },
  checks: { "the file exists": (s) => FILES[s.at] !== undefined },
  view: (s, a) => {
    const { path, added, removed } = FILES[s.at]!;
    const onKey = (e: KeyEvent) => {
      if (e.mod || e.alt) return;
      if (e.key === "k") a.step({ by: -1 });
      else if (e.key === "j") a.step({ by: 1 });
      else if (e.key === "v") a.toggle();
      else return;
      return true;
    };
    return (
      <Column maxWidth={270} gap="md">
        <Surface radius="md" padding="xs" border="none" shadow="sm" onKey={onKey}>
          <Ends
            start={
              <Toolbar label="Review">
                <Tooltip id="tip-previous" content="Previous file  K"><IconButton id="review-previous" icon="caret-up" label="Previous file" onPress={() => a.step({ by: -1 })} /></Tooltip>
                <Tooltip id="tip-next" content="Next file  J"><IconButton id="review-next" icon="caret-down" label="Next file" onPress={() => a.step({ by: 1 })} /></Tooltip>
                <Tooltip id="tip-viewed" content="Mark viewed  V"><IconButton id="review-viewed" icon="eye" label="Mark viewed" selected={s.viewed.includes(s.at)} onPress={() => a.toggle()} /></Tooltip>
              </Toolbar>
            }
            end={<Text size="xs" mono color="muted">{`${s.at + 1} / ${FILES.length}`}</Text>}
          />
        </Surface>
        <Stack gap="xs">
          <Text size="sm" mono role="status">{path}</Text>
          <Ends start={<Stack direction="row" gap="sm"><Text size="xs" mono color="success">{`+${added}`}</Text><Text size="xs" mono color="danger">{`−${removed}`}</Text></Stack>} end={<Text size="xs" color="muted">{`${s.viewed.length} of ${FILES.length} viewed`}</Text>} />
          <Canvas plain label="Files" width={270} height={5} shapes={FILES.map((_, i) => ({ box: true, x: i * 69, y: 0, width: 63, height: 5, radius: 2.5, color: s.viewed.includes(i) ? "success" : i === s.at ? "borderStrong" : "control" }))} />
        </Stack>
      </Column>
    );
  },
});
