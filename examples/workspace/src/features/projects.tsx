// The projects in the sidebar, with how much is open in each of them.
import { feature, ListRow, Stack } from "doomed";
import { PROJECTS } from "../projects";
import { Tasks } from "./tasks";

export const Projects = feature("projects", {
  uses: { tasks: Tasks },
  state: {},
  actions: {},
  view: (_s, _a, _db, { tasks }) => {
    const { items, project } = tasks.state;
    const openIn = (id: string) => String(items.filter((t) => t.project === id && !t.done).length);
    return (
      <Stack gap="xs" label="Projects">
        <ListRow label="All tasks" icon="inbox" end={String(items.filter((t) => !t.done).length)} selected={project === null} onPress={() => tasks.actions.showProject({ id: null })} />
        {PROJECTS.map(({ id, name }) => (
          <ListRow key={id} label={name} icon="board" end={openIn(id)} selected={project === id} onPress={() => tasks.actions.showProject({ id })} />
        ))}
      </Stack>
    );
  },
});
