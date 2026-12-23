// Layer 4: Preferences view reading/updating Tasks preferences via `uses`.
import {
  Checkbox,
  DatePicker,
  Drawer,
  feature,
  NumberInput,
  Slider,
  Stack,
  Switch,
  Text,
} from "doomed";
import { Tasks } from "./tasks";

export const Preferences = feature("preferences", {
  uses: { tasks: Tasks },
  state: {},
  actions: {},
  view: (_s, _a, _db, { tasks }) => (
    <Stack gap="md" label="Workspace Settings">
      <Text size="lg" role="heading">Workspace Settings</Text>
      <Switch
        id="pref-autosave"
        label="Auto Save"
        checked={tasks.state.autoSave}
        onChange={(value) => tasks.actions.setAutoSave({ value })}
      />
      <Checkbox
        id="pref-compact"
        label="Compact Density"
        checked={tasks.state.compactMode}
        onChange={(value) => tasks.actions.setCompactMode({ value })}
      />
      <NumberInput
        id="pref-capacity"
        label="Sprint Capacity"
        value={tasks.state.sprintCapacity}
        min={1}
        max={50}
        step={1}
        onChange={(value) => tasks.actions.setCapacity({ value })}
      />
      <Slider
        id="pref-volume"
        label="Notification Volume"
        value={tasks.state.volume}
        min={0}
        max={100}
        step={5}
        onChange={(value) => tasks.actions.setVolume({ value })}
      />
      <DatePicker
        id="pref-release-date"
        label="Target Release Date"
        value={tasks.state.releaseDate}
        onChange={(date) => tasks.actions.setReleaseDate({ date })}
      />
      <Drawer
        id="shortcuts-drawer"
        title="Keyboard Shortcuts"
        description="Global and widget navigation shortcuts."
        trigger="View Shortcuts"
        side="right"
      >
        <Text mono>⌘K — Open Command Palette</Text>
      </Drawer>
    </Stack>
  ),
});
