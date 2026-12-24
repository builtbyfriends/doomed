import { screen } from "doomed";
import { Shell } from "../components/Shell";
import { Preferences } from "../features/preferences";

export const SettingsScreen = screen("settings", {
  path: "/settings",
  title: "Settings",
  view: ({ navigate }) => (
    <Shell place="settings" navigate={navigate}>
      <Preferences />
    </Shell>
  ),
});
