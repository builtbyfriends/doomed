// One question for many rows: which token to revoke.
import { AlertDialog, feature, list, Stack, Text, text } from "doomed";
import { Action, Column, Ends, Labeled, TwoLines } from "../../components/parts";

const TOKENS = [
  { name: "ci-runner", code: "sk_live_…4f2a" },
  { name: "grafana-sync", code: "sk_live_…91cd" },
  { name: "local-dev", code: "sk_test_…07be" },
];

export const Tokens = feature("overlays-tokens", {
  state: { left: { ...list(text()), first: TOKENS.map(({ name }) => name) }, asks: text("") },
  actions: {
    ask: { input: { name: text() }, run: (s, { name }) => { s.asks = name; } },
    keep: { run: (s) => { s.asks = ""; } },
    /** The focus goes to the next row, or to the button that brings them back. */
    revoke: {
      run: (s, _, { ui }) => {
        const at = s.left.indexOf(s.asks);
        s.left = s.left.filter((name) => name !== s.asks);
        s.asks = "";
        const next = s.left[at] ?? s.left[at - 1];
        ui.focus(next ? `Revoke ${next}` : "Restore tokens");
      },
    },
    restore: { run: (s) => { s.left = TOKENS.map(({ name }) => name); } },
  },
  view: (s, a) => (
    <Column maxWidth={290}>
      <Labeled icon="key" weight="medium">API tokens</Labeled>
      {s.left.length ? (
        <Stack divided gap="xs">
          {TOKENS.filter(({ name }) => s.left.includes(name)).map(({ name, code }) => (
            <Ends key={name} start={<TwoLines title={name} detail={code} mono />} end={<Action compact variant="outline" color="danger" label={`Revoke ${name}`} says="Revoke" onPress={() => a.ask({ name })} />} />
          ))}
        </Stack>
      ) : (
        <Stack gap="sm" align="center">
          <Text size="sm" color="muted">No active tokens</Text>
          <Action variant="outline" label="Restore tokens" onPress={() => a.restore()} />
        </Stack>
      )}
      <AlertDialog id="revoke" open={s.asks !== ""} title={`Revoke ${s.asks}?`} description="Anything still using this token starts getting 401s right away." confirmLabel="Revoke token" cancelLabel="Keep it" onConfirm={() => a.revoke()} onCancel={() => a.keep()} />
    </Column>
  ),
});
