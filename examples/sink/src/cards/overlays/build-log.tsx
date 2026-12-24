// A log in a drawer, with a button that starts the build again.
import { choice, Drawer, feature, flag, Scroll, Stack, Surface, Text } from "doomed";
import { Action, Column, Ends } from "../../components/parts";

const LOG = [
  ["00:01", "Cloning acme/payments-gateway"],
  ["00:03", "Restored build cache from build 4820"],
  ["00:05", "Installing 412 packages with pnpm"],
  ["00:19", "Running tsc --build"],
  ["00:31", "src/ledger/settle.ts:88 error TS2322"],
  ["00:31", "  Type 'Cents' is not assignable to type 'number'."],
  ["00:32", "Found 1 error in src/ledger/settle.ts"],
  ["00:32", "Command failed with exit code 2"],
  ["00:48", "Build failed. Previous deploy keeps serving."],
];
const STATUS = { failed: ["● Build failed", "danger"], queued: ["● Rebuilding", "warning"], ready: ["● Live", "success"] } as const;

export const BuildLog = feature("overlays-build-log", {
  state: { status: choice(["failed", "queued", "ready"]), open: flag(false), queuing: flag(false) },
  actions: {
    setOpen: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
    retry: { run: (s) => { s.queuing = true; } },
  },
  timers: {
    queue: { every: (s) => (s.queuing ? 1000 : null), run: (s) => { s.queuing = false; s.open = false; s.status = "queued"; } },
    build: { every: (s) => (s.status === "queued" ? 2200 : null), run: (s) => { s.status = "ready"; } },
  },
  view: (s, a) => (
    <Column maxWidth={250}>
      <Surface color={STATUS[s.status][1]} radius="full" padding="xs"><Text size="xs" role="status">{STATUS[s.status][0]}</Text></Surface>
      <Stack gap="xs">
        <Text size="lg" serif>payments-gateway</Text>
        <Text size="sm" color="muted">Build 4821 · 48s</Text>
      </Stack>
      <Stack direction="row"><Action variant="outline" id="log-open" icon="terminal-window" label="View log" onPress={() => a.setOpen({ open: true })} /></Stack>
      <Drawer id="build-log" side="bottom" title="Build 4821" open={s.open} onDismiss={() => a.setOpen({ open: false })}>
        <Ends start={<Text size="sm" color="muted">payments-gateway failed after 48s.</Text>} end={<Action id="log-retry" label="Retry build" says={s.queuing ? "Queuing…" : "Retry build"} disabled={s.status !== "failed" || s.queuing} onPress={() => a.retry()} />} />
        <Scroll label="Log" maxHeight={240} gap="xs">
          {LOG.map(([time, line], i) => (
            <Stack key={i} direction="row" gap="sm">
              <Text size="xs" mono color="muted">{time!}</Text>
              <Text size="xs" mono color={/error|failed|assignable/i.test(line!) ? "danger" : "text"}>{line!}</Text>
            </Stack>
          ))}
        </Scroll>
      </Drawer>
    </Column>
  ),
});
