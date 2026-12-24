import { screen } from "doomed";
import { Shell } from "../components/Shell";
import { Projects } from "../features/projects";
import { Tasks } from "../features/tasks";

export const InboxScreen = screen("inbox", {
  path: "/",
  title: "Workspace",
  view: ({ navigate }) => (
    <Shell place="tasks" navigate={navigate} projects={<Projects />}>
      <Tasks />
    </Shell>
  ),
});
