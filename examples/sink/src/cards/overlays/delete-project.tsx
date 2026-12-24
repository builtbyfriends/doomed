// A question before something that can't be undone. It stays open while it works.
import { AlertDialog, choice, feature, Stack } from "doomed";
import { Action, IconTile, Panel, TwoLines } from "../../components/parts";

export const DeleteProject = feature("overlays-delete", {
  state: { phase: choice(["there", "asking", "deleting", "deleted"]) },
  actions: {
    ask: { run: (s) => { s.phase = "asking"; } },
    cancel: { run: (s) => { if (s.phase === "asking") s.phase = "there"; } },
    remove: { run: (s) => { s.phase = "deleting"; } },
    restore: { run: (s, _, { ui }) => { s.phase = "there"; ui.focus("Delete project"); } },
  },
  timers: { remove: { every: (s) => (s.phase === "deleting" ? 1100 : null), run: (s, { ui }) => { s.phase = "deleted"; ui.focus("Restore project"); } } },
  view: (s, a) => {
    const gone = s.phase === "deleted";
    return (
      <Panel maxWidth={266} padding="md">
        <Stack gap="md">
          <Stack direction="row" gap="sm" align="center">
            <IconTile name="clock-fill" />
            <TwoLines title="legacy-cron" monoTitle detail={gone ? "Deleted just now" : "Last deploy 41 days ago"} />
          </Stack>
          {gone ? (
            <Action wide variant="outline" id="project-restore" icon="arrow-counter-clockwise" label="Restore project" onPress={() => a.restore()} />
          ) : (
            <Action wide variant="outline" id="project-delete" icon="trash" label="Delete project" onPress={() => a.ask()} />
          )}
          <AlertDialog
            id="delete-project"
            open={s.phase === "asking" || s.phase === "deleting"}
            title="Delete legacy-cron?"
            description="Its 12 deployments and both domains go with it. This can’t be undone."
            confirmLabel={s.phase === "deleting" ? "Deleting…" : "Yes, delete it"}
            onConfirm={() => a.remove()}
            onCancel={() => a.cancel()}
          />
        </Stack>
      </Panel>
    );
  },
});
