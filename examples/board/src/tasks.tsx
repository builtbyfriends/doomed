import { Choice, choice, feature, Input, list, Press, Stack, Surface, Text, text } from "doomed";
import { boardSync, STATUSES } from "./sync";

const FILTERS = ["All", ...STATUSES] as const;
const NEXT = { "To do": "Start", Doing: "Finish", Done: "Reopen" } as const;

interface RowProps {
  task: { id: string; title: string; status: (typeof STATUSES)[number] };
  pending: boolean;
  onNext(): void;
  onTop(): void;
  onRemove(): void;
}

const Row = ({ task, pending, onNext, onTop, onRemove }: RowProps) => (
  <Stack label={task.title} direction="row" spread>
    <Text>{task.title}</Text>
    <Text color={task.status === "Done" ? "success" : "muted"}>{pending ? `${task.status}…` : task.status}</Text>
    <Press label={NEXT[task.status]} onPress={onNext} />
    <Press label="To the top" onPress={onTop} />
    <Press label="Remove" onPress={onRemove} />
  </Stack>
);

export const Tasks = feature("tasks", {
  sync: boardSync,
  state: { title: text(), filter: choice(FILTERS) },

  actions: {
    type: { input: { title: text() }, run: (s, { title }) => { s.title = title; } },
    add: {
      run: (s, _, { uid, db, mutate }) => {
        const title = s.title.trim();
        if (!title) return;
        const minOrder = db.tasks.all().reduce((min, t) => Math.min(min, t.order), 0);
        mutate.addTask({ id: uid(), title, order: minOrder - 1 });
        s.title = "";
      },
    },
    addMany: {
      input: { titles: list(text()) },
      run: (_s, { titles }, { db, mutate }) => {
        const maxOrder = db.tasks.all().reduce((max, t) => Math.max(max, t.order), 0);
        mutate.addManyTasks({ items: titles, baseOrder: maxOrder + 1 });
      },
    },
    next: {
      input: { id: text() },
      run: (_s, { id }, { mutate }) => mutate.advanceTask({ id }),
    },
    toTop: {
      input: { id: text() },
      run: (_s, { id }, { db, mutate }) => {
        const minOrder = db.tasks.all().reduce((min, t) => Math.min(min, t.order), 0);
        mutate.moveTaskToTop({ id, order: minOrder - 1 });
      },
    },
    remove: {
      input: { id: text() },
      run: (_s, { id }, { mutate }) => mutate.removeTask({ id }),
    },
    filter: { input: { filter: choice(FILTERS) }, run: (s, { filter }) => { s.filter = filter; } },
  },

  checks: {
    "Each task is there once": (_s, db) => new Set(db.tasks.all().map(({ id }) => id)).size === db.tasks.count(),
  },

  view: (s, a, db) => {
    const all = [...db.tasks.all()].sort((x, y) => x.order - y.order);
    const shown = s.filter === "All" ? all : all.filter(({ status }) => status === s.filter);
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="md">
          <Text size="lg" role="heading">Tasks</Text>
          <Choice label="Show" value={s.filter} options={FILTERS} onChange={(filter) => a.filter({ filter: filter as typeof s.filter })} />
          <Text color="muted">{`${shown.length} of ${all.length}`}</Text>
        </Stack>
        <Stack direction="row">
          <Input label="New task" value={s.title} onChange={(title) => a.type({ title })} onSubmit={() => a.add()} />
          <Press label="Add" color="accent" disabled={!s.title.trim()} onPress={() => a.add()} />
        </Stack>
        <Surface>
          <Stack label="Task list" divided>
            {shown.map((task) => (
              <Row
                key={task.id}
                task={task}
                pending={db.tasks.hasPending(task.id)}
                onNext={() => a.next({ id: task.id })}
                onTop={() => a.toTop({ id: task.id })}
                onRemove={() => a.remove({ id: task.id })}
              />
            ))}
          </Stack>
        </Surface>
      </Stack>
    );
  },
});
