import { Choice, choice, feature, Input, list, number, Press, record, Stack, Surface, Text, text } from "doomed";

const STATUSES = ["To do", "Doing", "Done"] as const;
const FILTERS = ["All", ...STATUSES] as const;
const NEXT = { "To do": "Start", Doing: "Finish", Done: "Reopen" } as const;

const Task = record({ id: number(), title: text(), status: choice(STATUSES) });

interface RowProps {
  task: { id: number; title: string; status: (typeof STATUSES)[number] };
  onNext(): void;
  onTop(): void;
  onRemove(): void;
}

const Row = ({ task, onNext, onTop, onRemove }: RowProps) => (
  <Stack label={task.title} direction="row" spread>
    <Text>{task.title}</Text>
    <Text color={task.status === "Done" ? "success" : "muted"}>{task.status}</Text>
    <Press label={NEXT[task.status]} onPress={onNext} />
    <Press label="To the top" onPress={onTop} />
    <Press label="Remove" onPress={onRemove} />
  </Stack>
);

export const Tasks = feature("tasks", {
  state: { tasks: list(Task), next: number(1), title: text(), filter: choice(FILTERS) },

  actions: {
    type: { input: { title: text() }, run: (s, { title }) => { s.title = title; } },
    add: {
      run: (s) => {
        const title = s.title.trim();
        if (!title) return;
        s.tasks.unshift({ id: s.next++, title, status: "To do" });
        s.title = "";
      },
    },
    addMany: {
      input: { titles: list(text()) },
      run: (s, { titles }) => { for (const title of titles) s.tasks.push({ id: s.next++, title, status: "To do" }); },
    },
    next: {
      input: { id: number() },
      run: (s, { id }) => {
        const task = s.tasks.find((task) => task.id === id);
        if (task) task.status = STATUSES[(STATUSES.indexOf(task.status) + 1) % STATUSES.length]!;
      },
    },
    toTop: {
      input: { id: number() },
      run: (s, { id }) => { s.tasks = [...s.tasks.filter((task) => task.id === id), ...s.tasks.filter((task) => task.id !== id)]; },
    },
    remove: { input: { id: number() }, run: (s, { id }) => { s.tasks = s.tasks.filter((task) => task.id !== id); } },
    filter: { input: { filter: choice(FILTERS) }, run: (s, { filter }) => { s.filter = filter; } },
  },

  checks: {
    "Each task is there once": (s) => new Set(s.tasks.map(({ id }) => id)).size === s.tasks.length,
  },

  view: (s, a) => {
    const shown = s.filter === "All" ? s.tasks : s.tasks.filter(({ status }) => status === s.filter);
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="md">
          <Text size="lg" role="heading">Tasks</Text>
          <Choice label="Show" value={s.filter} options={FILTERS} onChange={(filter) => a.filter({ filter: filter as typeof s.filter })} />
          <Text color="muted">{`${shown.length} of ${s.tasks.length}`}</Text>
        </Stack>
        <Stack direction="row">
          <Input label="New task" value={s.title} onChange={(title) => a.type({ title })} onSubmit={() => a.add()} />
          <Press label="Add" color="accent" disabled={!s.title.trim()} onPress={() => a.add()} />
        </Stack>
        <Surface>
          <Stack label="Task list" divided>
            {shown.map((task) => (
              <Row key={task.id} task={task} onNext={() => a.next({ id: task.id })} onTop={() => a.toTop({ id: task.id })} onRemove={() => a.remove({ id: task.id })} />
            ))}
          </Stack>
        </Surface>
      </Stack>
    );
  },
});
