// A code in six boxes that is checked when it's complete.
import { choice, feature, OtpInput, Text, text } from "doomed";
import { Action, Column, Ends } from "../../components/parts";

export const Verify = feature("forms-verify", {
  state: { code: text(""), phase: choice(["idle", "checking", "ok"]), sending: choice(["no", "yes"]) },
  actions: {
    type: { input: { code: text() }, run: (s, { code }) => { s.code = code; s.phase = code.length === 6 ? "checking" : "idle"; } },
    resend: { run: (s) => { s.sending = "yes"; } },
  },
  timers: {
    check: { every: (s) => (s.phase === "checking" ? 900 : null), run: (s) => { s.phase = "ok"; } },
    send: { every: (s) => (s.sending === "yes" ? 900 : null), run: (s) => { s.sending = "no"; } },
  },
  view: (s, a) => (
    <Column maxWidth={262} gap="md">
      <Text size="sm" color="muted" align="center">Code sent to +1 415 ••• 0192</Text>
      <OtpInput id="verify-code" label="Verification code" length={6} groupSize={3} value={s.code} onChange={(code) => a.type({ code })} />
      <Ends
        start={<Text size="sm" color={s.phase === "ok" ? "success" : "muted"} role="status">{{ idle: "Didn’t get it?", checking: "Checking…", ok: "✓ Verified" }[s.phase]}</Text>}
        end={<Action compact variant="ghost" id="verify-resend" label="Resend code" says={s.sending === "yes" ? "Sending…" : "Resend code"} onPress={() => a.resend()} />}
      />
    </Column>
  ),
});
