// The sidebar that every screen has, and the screen next to it.
import { ListRow, Stack, Surface, Text, type Node } from "doomed";

export function Shell({ place, navigate, projects, children }: { place: "tasks" | "settings"; navigate: (path: string) => void; projects?: Node; children?: Node }) {
  return (
    <Stack direction="row" height="fill" gap="none">
      <Surface color="surfaceLow" width="sidebar" height="fill" padding="sm" label="Sidebar">
        <Stack gap="md" height="fill" end={<ListRow id="nav-settings" label="Settings" icon="filter" selected={place === "settings"} onPress={() => navigate("/settings")} />}>
          <Surface color="surfaceLow" border="none" padding={{ x: "sm", y: "xs" }}>
            <Text weight="bold">Workspace</Text>
          </Surface>
          {projects ?? <ListRow id="nav-tasks" label="Tasks" icon="back" onPress={() => navigate("/")} />}
        </Stack>
      </Surface>
      {children}
    </Stack>
  );
}
