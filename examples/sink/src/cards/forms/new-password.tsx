// How strong a new password is, and what it still needs.
import { Canvas, feature, flag, Icon, IconButton, Input, Stack, Text, text } from "doomed";
import { Column, Ends, Framed } from "../../components/parts";

const RULES = [
  { label: "8+ characters", test: (value: string) => value.length >= 8 },
  { label: "A number", test: (value: string) => /\d/.test(value) },
  { label: "A symbol", test: (value: string) => /[^\w\s]/.test(value) },
];
const WORDS = ["Too short", "Weak", "Fair", "Good", "Strong"];
const INKS = ["muted", "danger", "warning", "success", "success"] as const;

export const NewPassword = feature("forms-new-password", {
  state: { password: text("lagos2026"), shown: flag(false) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.password = to; } },
    toggle: { run: (s) => { s.shown = !s.shown; } },
  },
  view: (s, a) => {
    const passed = RULES.filter(({ test }) => test(s.password)).length;
    const score = s.password ? Math.min(4, passed + (s.password.length >= 12 ? 1 : 0)) : 0;
    return (
      <Column maxWidth={270}>
        <Ends start={<Text size="sm" weight="medium">New password</Text>} end={<Text size="xs" color={INKS[score]} role="status">{WORDS[score]}</Text>} />
        <Framed end={<IconButton id="password-show" icon={s.shown ? "eye-slash" : "eye"} label={s.shown ? "Hide password" : "Show password"} onPress={() => a.toggle()} />}>
          <Input label="New password" variant="plain" width="fill" secure={!s.shown} value={s.password} onChange={(to) => a.type({ to })} />
        </Framed>
        <Canvas plain label={`Strength ${score} of 4`} width={270} height={5} shapes={[0, 1, 2, 3].map((i) => ({ box: true, x: i * 68, y: 0, width: 64, height: 5, radius: 2.5, color: i < score ? INKS[score]! : "borderStrong" }))} />
        <Stack direction="row" gap="md" label="Password rules">
          {RULES.map(({ label, test }) => {
            const met = test(s.password);
            return (
              <Stack key={label} direction="row" gap="xs" align="center">
                <Icon name={met ? "check" : "circle"} size={12} color={met ? "success" : "muted"} label={met ? "Done" : "To do"} />
                <Text size="xs" color={met ? "text" : "muted"}>{label}</Text>
              </Stack>
            );
          })}
        </Stack>
      </Column>
    );
  },
});
