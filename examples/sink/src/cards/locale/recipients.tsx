// Names and emails that become tokens, however they are pasted.
import { feature, Grid, Input, list, Press, record, Stack, Surface, Text, text } from "doomed";
import { Action, Ends } from "../../components/parts";

const EMAIL = /^(?:"?([^"<]*?)"?\s*<)?([^\s<>@,;]+@[^\s<>@,;]+\.[a-z]{2,})>?$/i;
const SHEET = "Grace Hopper <grace@navy.mil>\nKatherine Johnson <kj@nasa.gov>, alan@bletchley.uk\nnot-an-email; margaret@apollo.org";
interface Person { name: string; email: string }

/** Takes the emails out of a text. The rest stays as text. */
function read(text: string): { people: Person[]; rest: string } {
  const people: Person[] = [];
  const rest: string[] = [];
  for (const piece of text.split(/[,;\n\t]+/).map((each) => each.trim()).filter(Boolean)) {
    const match = EMAIL.exec(piece);
    if (match) people.push({ name: match[1]?.trim() || match[2]!, email: match[2]! });
    else rest.push(piece);
  }
  return { people, rest: rest.join(" ") };
}
const write = ({ name, email }: Person) => (name === email ? email : `${name} <${email}>`);
function add(s: { people: Person[]; typed: string }, text: string): void {
  const { people, rest } = read(text);
  s.people = [...s.people, ...people.filter(({ email }) => !s.people.some((known) => known.email === email))];
  s.typed = rest;
}

export const Recipients = feature("language-recipients", {
  state: { people: { ...list(record({ name: text(), email: text() })), first: [{ name: "Ada Lovelace", email: "ada@engine.org" }] }, typed: text("") },
  actions: {
    type: { input: { typed: text() }, run: (s, { typed }) => { if (/[,;\n\t]/.test(typed) || (typed.length > s.typed.length + 3 && typed.includes("@"))) add(s, typed); else s.typed = typed; } },
    finish: { run: (s) => add(s, s.typed) },
    paste: { run: (s) => add(s, `${s.typed}\n${SHEET}`) },
    remove: { input: { email: text() }, run: (s, { email }) => { s.people = s.people.filter((person) => person.email !== email); } },
    removeLast: { run: (s) => { s.people.pop(); } },
    clear: { run: (s) => { s.people = []; s.typed = ""; } },
  },
  checks: { "nobody is in it twice": (s) => new Set(s.people.map(({ email }) => email)).size === s.people.length },
  view: (s, a) => (
    <Grid columns="auto" minColumnWidth={260} gap="md">
      <Surface color="surfaceLow" radius="sm" padding="sm">
        <Stack gap="sm">
          <Stack gap="none">{SHEET.split(/\n|(?<=[,;]) /).map((line) => <Text key={line} size="xs" mono color="muted">{line}</Text>)}</Stack>
          <Stack direction="row"><Action compact variant="outline" icon="clipboard-text" label="Paste these" onPress={() => a.paste()} /></Stack>
        </Stack>
      </Surface>
      <Stack width="fill" gap="xs">
        <Surface padding="sm" border="none" shadow="sm">
          <Stack direction="row" gap="xs" align="center">
            <Text size="sm" color="muted">To</Text>
            {s.people.map(({ name, email }) => <Press key={email} label={`Remove ${name}`} compact radius="sm" onPress={() => a.remove({ email })}><Text size="xs">{`${name} ×`}</Text></Press>)}
            <Input label="Recipients" placeholder={s.people.length ? "Add more" : "Paste names and emails"} variant="plain" value={s.typed} onChange={(typed) => a.type({ typed })} onSubmit={() => a.finish()} onKey={(e) => { if (e.key !== "Backspace" || s.typed || !s.people.length) return; a.removeLast(); return true; }} />
          </Stack>
        </Surface>
        <Ends start={<Text size="xs" role="status">{`${s.people.length} ${s.people.length === 1 ? "recipient" : "recipients"}${s.typed ? ` · “${s.typed}” isn’t an email` : ""}`}</Text>} end={<Action compact variant="ghost" label="Clear" disabled={!s.people.length && !s.typed} onPress={() => a.clear()} />} />
        <Text size="xs" mono color="muted" truncate>{s.people.map(write).join(", ") || " "}</Text>
      </Stack>
    </Grid>
  ),
});
