// Layer 5: Inbox Screen composing header navigation + Tasks feature.
import { Press, screen, Stack, Text } from "doomed";
import { Tasks } from "../features/tasks";

export const InboxScreen = screen("inbox", {
  path: "/",
  title: "Workspace — Inbox",
  view: ({ navigate }) => (
    <Stack gap="md">
      <Stack direction="row" align="center" start={<Text size="xl" role="heading">Workspace</Text>} end={
        <Press id="nav-settings" label="Settings" variant="outline" onPress={() => navigate("/settings")} />
      } />
      <Tasks />
    </Stack>
  ),
});
