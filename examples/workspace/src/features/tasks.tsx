// The tasks: what is on the list, which one is open, and what a new one gets.
import { Choice, choice, CommandPalette, DataTable, EmptyState, feature, flag, IconButton, Input, list, number, optional, Press, record, Scroll, Stack, Surface, Text, text, Toaster } from "doomed";
import { TaskDetails } from "../components/TaskDetails";
import { capital, PROJECTS, shortDate } from "../projects";

const Task = record({
  id: text(),
  title: text(),
  project: text("runtime"),
  priority: text("medium"),
  points: number(3),
  dueDate: text("2026-06-15"),
  done: flag(false),
});

const FIRST_TASKS = [
  { id: "t1", title: "Fix dragging at the edge", project: "runtime", priority: "urgent", points: 5, dueDate: "2026-06-12", done: false },
  { id: "t2", title: "Keep the browser history", project: "runtime", priority: "high", points: 3, dueDate: "2026-06-18", done: false },
  { id: "t3", title: "Pick a range of dates", project: "components", priority: "medium", points: 3, dueDate: "2026-06-19", done: false },
  { id: "t4", title: "Write the focus guide", project: "docs", priority: "medium", points: 2, dueDate: "2026-06-22", done: false },
  { id: "t5", title: "Highlight the hovered row", project: "components", priority: "low", points: 1, dueDate: "2026-06-26", done: false },
  { id: "t6", title: "Record the first video", project: "docs", priority: "low", points: 2, dueDate: "2026-06-05", done: true },
];

const COLUMNS = [
  { key: "title", label: "Task", sortable: true },
  { key: "priority", label: "Priority", width: 72, format: capital },
  { key: "dueDate", label: "Due", sortable: true, width: 72, format: shortDate },
  { key: "points", label: "Points", sortable: true, width: 56 },
];

export const Tasks = feature("tasks", {
  state: {
    items: { ...list(Task), first: FIRST_TASKS },
    draft: text(""),
    project: optional(text()),
    shown: choice(["Open", "Done"]),
    openId: optional(text()),
    isFinding: flag(false),
    sprintPoints: number(15),
    newDueDate: text("2026-06-20"),
    tellsAdded: flag(true),
    notices: list(record({ id: text(), message: text() })),
  },
  actions: {
    setDraft: { input: { value: text() }, run: (s, { value }) => { s.draft = value; } },
    addTask: {
      run: (s, _, { uid }) => {
        const title = s.draft.trim();
        if (!title) return;
        const id = uid();
        s.items.push({ id, title, project: s.project ?? "runtime", priority: "medium", points: 2, dueDate: s.newDueDate, done: false });
        s.draft = "";
        s.shown = "Open";
        s.openId = id;
        if (s.tellsAdded) s.notices.push({ id: uid(), message: `Added “${title}”` });
      },
    },
    open: {
      input: { id: text() },
      run: (s, { id }) => {
        const task = s.items.find((t) => t.id === id);
        if (!task) return;
        s.openId = id;
        s.shown = task.done ? "Done" : "Open";
        s.isFinding = false;
        if (s.project && s.project !== task.project) s.project = null;
      },
    },
    close: { run: (s) => { s.openId = null; } },
    setPriority: { input: { id: text(), priority: text() }, run: (s, { id, priority }) => { for (const t of s.items) if (t.id === id) t.priority = priority; } },
    setPoints: { input: { id: text(), points: number() }, run: (s, { id, points }) => { for (const t of s.items) if (t.id === id) t.points = Math.max(1, Math.min(13, points)); } },
    setDone: { input: { id: text(), done: flag() }, run: (s, { id, done }) => { for (const t of s.items) if (t.id === id) t.done = done; s.openId = null; } },
    showProject: { input: { id: optional(text()) }, run: (s, { id }) => { s.project = id; s.openId = null; } },
    show: { input: { shown: choice(["Open", "Done"]) }, run: (s, { shown }) => { s.shown = shown; s.openId = null; } },
    find: { input: { on: flag() }, run: (s, { on }) => { s.isFinding = on; } },
    setSprintPoints: { input: { value: number() }, run: (s, { value }) => { s.sprintPoints = Math.max(1, Math.min(50, value)); } },
    setNewDueDate: { input: { date: text() }, run: (s, { date }) => { s.newDueDate = date; } },
    setTellsAdded: { input: { value: flag() }, run: (s, { value }) => { s.tellsAdded = value; } },
    dismiss: { input: { id: text() }, run: (s, { id }) => { s.notices = s.notices.filter((n) => n.id !== id); } },
  },
  shortcuts: {
    "mod+k": (s, a) => a.find({ on: !s.isFinding }),
  },
  checks: {
    "A sprint has 1 to 50 points": (s) => s.sprintPoints >= 1 && s.sprintPoints <= 50,
    "Every task has a title": (s) => s.items.every((t) => t.title.trim().length > 0),
    "The open task is on the list": (s) => s.openId === null || s.items.some((t) => t.id === s.openId),
  },
  view: (s, a) => {
    const inProject = s.items.filter((t) => s.project === null || t.project === s.project);
    const shown = inProject.filter((t) => t.done === (s.shown === "Done"));
    const openTask = shown.find((t) => t.id === s.openId);
    const planned = s.items.filter((t) => !t.done).reduce((sum, t) => sum + t.points, 0);
    const over = planned - s.sprintPoints;
    return (
      <Stack direction="row" gap="none" width="fill" height="fill" divided label="Tasks">
        <Surface color="surface" border="none" radius="none" width="fill" height="fill" padding={{ x: "lg", y: "lg" }}>
          <Scroll height="fill" gap="md">
            <Stack
              direction="row"
              align="center"
              start={
                <Stack gap="none">
                  <Text size="lg" role="heading">{PROJECTS.find((p) => p.id === s.project)?.name ?? "All tasks"}</Text>
                  <Text size="sm" color={over > 0 ? "danger" : "muted"}>
                    {over > 0 ? `${over} ${over === 1 ? "point" : "points"} too many for this sprint` : `${planned} of ${s.sprintPoints} points in this sprint`}
                  </Text>
                </Stack>
              }
              end={
                <Stack direction="row" gap="sm" align="center">
                  <IconButton id="find" icon="search" label="Find a task" ink="muted" onPress={() => a.find({ on: true })} />
                  <Choice label="Show" value={s.shown} options={["Open", "Done"]} onChange={(shown) => a.show({ shown: shown as "Open" | "Done" })} />
                </Stack>
              }
            />
            <Stack direction="row" gap="sm" align="center">
              <Input label="New task" placeholder="What needs to be done?" width="fill" value={s.draft} onChange={(value) => a.setDraft({ value })} onSubmit={() => a.addTask()} />
              <Press label="Add" color="accent" disabled={!s.draft.trim()} onPress={() => a.addTask()} />
            </Stack>
            <Stack label="Task list">
              {shown.length > 0 ? (
                <DataTable id="tasks-table" label="Tasks" selectable="single" selected={openTask ? [openTask.id] : []} onRowPress={(id) => a.open({ id })} columns={COLUMNS} rows={shown} />
              ) : (
                <EmptyState title={s.shown === "Done" ? "Nothing done yet" : "Nothing to do"} detail={s.shown === "Done" ? "Tasks that you finish show up here." : "Add a task above."} />
              )}
            </Stack>
          </Scroll>
        </Surface>
        {openTask && (
          <TaskDetails
            task={openTask}
            onPriority={(priority) => a.setPriority({ id: openTask.id, priority })}
            onPoints={(points) => a.setPoints({ id: openTask.id, points })}
            onDone={() => a.setDone({ id: openTask.id, done: !openTask.done })}
            onClose={() => a.close()}
          />
        )}
        <CommandPalette
          id="finder"
          open={s.isFinding}
          onDismiss={() => a.find({ on: false })}
          groups={PROJECTS.map(({ id, name }) => ({
            heading: name,
            items: s.items.filter((t) => t.project === id).map((t) => ({ id: t.id, label: t.title, onSelect: () => a.open({ id: t.id }) })),
          })).filter(({ items }) => items.length > 0)}
        />
        <Toaster id="notices" toasts={s.notices.map(({ id, message }) => ({ id, message, color: "success" as const }))} onDismiss={(id) => a.dismiss({ id })} />
      </Stack>
    );
  },
});
