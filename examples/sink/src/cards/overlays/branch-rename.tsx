// A menu item that opens a dialog.
import { Dialog, Divider, feature, flag, Input, Menu, Stack, Text, text } from "doomed";
import { Action, Ends, IconTile, Labeled, Panel, TwoLines } from "../../components/parts";

export const BranchRename = feature("overlays-branch", {
  state: { branch: text("feat/usage-alerts"), note: text("3 commits ahead of develop"), draft: text(""), open: flag(false) },
  actions: {
    say: { input: { note: text(), copies: flag() }, run: (s, { note, copies }, { ui }) => { s.note = note; if (copies) ui.copy(s.branch); } },
    start: { run: (s) => { s.draft = s.branch; s.open = true; } },
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; } },
    cancel: { run: (s) => { s.open = false; } },
    rename: {
      run: (s) => {
        const name = s.draft.trim().replace(/\s+/g, "-");
        if (name && name !== s.branch) {
          s.branch = name;
          s.note = "Renamed on origin";
        }
        s.open = false;
      },
    },
  },
  view: (s, a) => (
    <Panel maxWidth={266} padding="md">
      <Stack gap="sm">
        <Ends
          start={<Stack direction="row" gap="sm" align="center"><IconTile name="git-branch" size={36} fill="accent" color="onAccent" /><TwoLines title={s.branch} detail={s.note} monoTitle /></Stack>}
          end={
            <Menu
              id="branch"
              label="Branch actions"
              triggerIcon="dots-three"
              placement="bottom-end"
              items={[
                { id: "rename", label: "Rename…", icon: "pencil-simple", onSelect: () => a.start() },
                { id: "copy", label: "Copy name", icon: "copy", onSelect: () => a.say({ note: "Name copied", copies: true }) },
                { id: "compare", label: "Compare with develop", icon: "git-pull-request", onSelect: () => a.say({ note: "+148 −31 against develop", copies: false }) },
              ]}
            />
          }
        />
        <Divider />
        <Labeled icon="git-pull-request-fill" size="xs" color="muted">Draft pull request · 2 reviewers</Labeled>
      </Stack>
      <Dialog
        id="branch-rename"
        title="Rename branch"
        open={s.open}
        onDismiss={() => a.cancel()}
        footer={<Stack direction="row" end={<Stack direction="row" gap="xs"><Action variant="outline" label="Keep current" onPress={() => a.cancel()} /><Action label="Rename" onPress={() => a.rename()} /></Stack>} />}
      >
        <Text size="sm" color="muted">Open pull requests follow the new name.</Text>
        <Input label="Branch name" value={s.draft} onChange={(to) => a.type({ to })} onSubmit={() => a.rename()} />
      </Dialog>
    </Panel>
  ),
});
