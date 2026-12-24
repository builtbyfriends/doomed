// What people can change about how new tasks and sprints work.
import { DatePicker, Drawer, feature, FieldRow, Kbd, NumberInput, Stack, Surface, Switch, Text } from "doomed";
import { Tasks } from "./tasks";

export const Preferences = feature("preferences", {
  uses: { tasks: Tasks },
  state: {},
  actions: {},
  view: (_s, _a, _db, { tasks: { state, actions } }) => (
    <Surface color="surface" border="none" radius="none" width="fill" height="fill" padding="lg" label="Settings">
      <Stack gap="lg" maxWidth={560}>
        <Text size="lg" role="heading">Settings</Text>
        <Stack divided gap="md">
          <FieldRow label="Points in a sprint" value={<NumberInput id="sprint-points" label="Points in a sprint" value={state.sprintPoints} min={1} max={50} onChange={(value) => actions.setSprintPoints({ value })} />} />
          <FieldRow label="New tasks are due on" value={<DatePicker id="new-due-date" label="New tasks are due on" value={state.newDueDate} onChange={(date) => actions.setNewDueDate({ date })} />} />
          <Switch id="tells-added" label="Say when a task was added" checked={state.tellsAdded} onChange={(value) => actions.setTellsAdded({ value })} />
        </Stack>
        <Drawer id="shortcuts-drawer" title="Keyboard shortcuts" trigger="Keyboard shortcuts" side="right">
          <Stack direction="row" align="center" start={<Text>Find a task</Text>} end={<Kbd>⌘K</Kbd>} />
        </Drawer>
      </Stack>
    </Surface>
  ),
});
