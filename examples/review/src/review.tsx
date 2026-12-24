import { choice, feature, Choice, Input, list, number, optional, Press, record, Scroll, Stack, Surface, text, Text } from "doomed";
import { Diff, FileTree, highlighter } from "@doomed/code";
import json from "@shikijs/langs-precompiled/json";
import typescript from "@shikijs/langs-precompiled/typescript";
import { CHANGES, FILES } from "./files";

const code = highlighter([typescript, json]);
const place = { path: text(), side: choice(["after", "before"]), line: number() };

export const Review = feature("review", {
  state: {
    path: text("src/cart/total.ts"),
    layout: choice(["unified", "split", "blended"]),
    comments: list(record({ ...place, body: text() })),
    writing: optional(record(place)),
    draft: text(),
  },
  actions: {
    show: { input: { path: text() }, run: (s, { path }) => { s.path = path; s.writing = null; } },
    lay: { input: { layout: choice(["unified", "split", "blended"]) }, run: (s, { layout }) => { s.layout = layout; } },
    write: {
      input: { side: choice(["after", "before"]), line: number() },
      run: (s, { side, line }) => {
        s.writing = { path: s.path, side, line };
        s.draft = "";
      },
    },
    type: { input: { draft: text() }, run: (s, { draft }) => { s.draft = draft; } },
    cancel: { run: (s) => { s.writing = null; } },
    send: {
      run: (s) => {
        if (!s.writing || !s.draft.trim()) return;
        s.comments.push({ ...s.writing, body: s.draft.trim() });
        s.writing = null;
      },
    },
  },
  view: (s, a) => {
    const change = CHANGES.find(({ path }) => path === s.path);
    const notes = s.comments
      .filter(({ path }) => path === s.path)
      .map(({ side, line, body }) => ({ side, line, content: <Text>{body}</Text> }));
    if (s.writing) {
      notes.push({
        ...s.writing,
        content: (
          <Stack direction="row">
            <Input label="Comment" value={s.draft} onChange={(draft) => a.type({ draft })} onSubmit={() => a.send()} />
            <Press label="Add comment" color="accent" onPress={() => a.send()} />
            <Press label="Cancel" onPress={() => a.cancel()} />
          </Stack>
        ),
      });
    }
    return (
      <Stack direction="row">
        <Surface width="sidebar" label="Files">
          <FileTree id="files" label="Files" search files={FILES} selected={s.path} onSelect={(path) => a.show({ path })} />
        </Surface>
        <Scroll label="Changes" height="fill">
          <Surface padding="md" border="none" radius="none" color="surfaceLow">
            <Stack gap="md">
              <Stack direction="row" spread>
                <Text size="lg" role="heading">Add tax and coupons</Text>
                <Choice label="Layout" value={s.layout} options={["unified", "split", "blended"]} onChange={(layout) => a.lay({ layout: layout as "unified" | "split" | "blended" })} />
              </Stack>
              {change ? (
                <Diff path={change.path} before={change.before} after={change.after} code={code} layout={s.layout} notes={notes} onLine={(at) => a.write(at)} />
              ) : (
                <Text color="muted">{`${s.path} has no changes`}</Text>
              )}
            </Stack>
          </Surface>
        </Scroll>
      </Stack>
    );
  },
});
