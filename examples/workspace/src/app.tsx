// A task list made of components, features and screens.
import { app, createRouter } from "doomed";
import { Preferences } from "./features/preferences";
import { Projects } from "./features/projects";
import { Tasks } from "./features/tasks";
import { InboxScreen } from "./screens/InboxScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

export const Router = createRouter({
  screens: [InboxScreen, SettingsScreen],
  initial: "/",
});

export default app({
  title: "Workspace",
  features: [Tasks, Projects, Preferences, Router],
  view: () => <Router />,
});
