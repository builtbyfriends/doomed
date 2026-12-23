// Full Components -> Features -> Screens reference app.
import { app, createRouter } from "doomed";
import { Preferences } from "./features/preferences";
import { Tasks } from "./features/tasks";
import { InboxScreen } from "./screens/InboxScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

export const Router = createRouter({
  screens: [InboxScreen, SettingsScreen],
  initial: "/",
});

export default app({
  title: "Workspace",
  features: [Tasks, Preferences, Router],
  view: () => <Router />,
});
