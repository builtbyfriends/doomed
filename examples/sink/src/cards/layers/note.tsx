// A popover that asks before it throws away what someone typed.
import { Canvas, feature, flag, Popover, Stack, Text, text, TextArea } from "doomed";
import { Action, Panel, TwoLines } from "../../components/parts";

export const Note = feature("overlays-discard", {
  state: { note: text("Rotate after the 14:00 deploy."), draft: text(""), open: flag(false), asking: flag(false) },
  actions: {
    open: { run: (s) => { s.open = true; s.draft = s.note; s.asking = false; } },
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; s.asking = false; } },
    /** A click outside or Escape. */
    dismiss: { run: (s) => { if (s.draft === s.note) s.open = false; else s.asking = true; } },
    keep: { run: (s, _, { ui }) => { s.asking = false; ui.focus("Note"); } },
    discard: { run: (s) => { s.open = false; } },
    save: { run: (s) => { s.note = s.draft.trim(); s.open = false; } },
  },
  view: (s, a) => (
    <Panel maxWidth={266} padding="md">
      <Stack gap="sm">
        <Stack direction="row" gap="sm">
          <Canvas plain label="Not done" width={18} height={18} shapes={[{ box: true, x: 1, y: 1, width: 16, height: 16, radius: 5, color: "surface", border: "borderStrong", borderWidth: 1.5 }]} />
          <TwoLines title="Rotate the staging keys" detail="Due today · Infra" weight="bold" />
        </Stack>
        <Action id="note-open" variant="default" wide start icon="pencil-simple" label="Edit the note" says={s.note || "Add a note"} onPress={() => a.open()} />
        <Popover id="note" label="Edit note" open={s.open} anchor="note-open" onDismiss={() => a.dismiss()}>
          <Stack gap="none"><Text size="sm" weight="bold">Edit note</Text><Text size="xs" color="muted">Only your team sees it.</Text></Stack>
          <TextArea label="Note" rows={3} value={s.draft} onChange={(to) => a.type({ to })} />
          {s.asking ? (
            <Stack gap="xs">
              <Text size="sm" role="alert">Discard changes?</Text>
              <Stack direction="row" gap="xs"><Action compact variant="outline" label="Keep editing" onPress={() => a.keep()} /><Action compact color="danger" label="Discard" onPress={() => a.discard()} /></Stack>
            </Stack>
          ) : (
            <Stack direction="row" gap="xs"><Action compact variant="outline" label="Cancel" onPress={() => a.discard()} /><Action compact label="Save" onPress={() => a.save()} /></Stack>
          )}
        </Popover>
      </Stack>
    </Panel>
  ),
});
