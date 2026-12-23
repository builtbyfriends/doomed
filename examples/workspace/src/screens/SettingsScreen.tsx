// Layer 5: Settings Screen composing header navigation + Preferences feature.
import { Press, screen, Stack, Text } from "doomed";
import { Preferences } from "../features/preferences";

export const SettingsScreen = screen("settings", {
  path: "/settings",
  title: "Workspace — Settings",
  view: ({ navigate }) => (
    <Stack gap="md">
      <Stack direction="row" align="center" start={<Text size="xl" role="heading">Workspace</Text>} end={
        <Press id="nav-inbox" label="Back to Inbox" variant="outline" onPress={() => navigate("/")} />
      } />
      <Preferences />
    </Stack>
  ),
});
