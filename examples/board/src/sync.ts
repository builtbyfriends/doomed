import { choice, collection, defineSync, list, number, optional, text } from "doomed";

export const STATUSES = ["To do", "Doing", "Done"] as const;
export const COLORS = ["text", "muted", "accent", "danger", "success"] as const;

export const Task = collection(
  "tasks",
  {
    title: text(),
    status: choice(STATUSES),
    order: number(0),
  },
  { indexes: { byStatus: ["status"] } },
);

export const Stroke = collection("strokes", {
  points: list(number()),
  stroke: number(2),
  color: choice(COLORS),
  fill: optional(choice(COLORS)),
  order: number(0),
});

export const Note = collection("notes", {
  x: number(),
  y: number(),
  text: text(),
  size: choice(["sm", "md", "lg", "xl"], "md"),
  color: choice(COLORS),
});

export const boardSync = defineSync({
  collections: { tasks: Task, strokes: Stroke, notes: Note },
  presence: {
    cursors: true,
    state: {
      name: text("Collaborator"),
      color: choice(["accent", "info", "warning", "success", "danger"]),
    },
  },
  mutators: {
    addTask: {
      input: { id: text(), title: text(), order: number() },
      run: (tx, { id, title, order }) => {
        tx.tasks.put({ id, title, status: "To do", order });
      },
    },
    addManyTasks: {
      input: { items: list(text()), baseOrder: number() },
      run: (tx, { items, baseOrder }) => {
        items.forEach((title, i) => {
          tx.tasks.put({ id: `t_${baseOrder}_${i}`, title, status: "To do", order: baseOrder + i });
        });
      },
    },
    advanceTask: {
      input: { id: text() },
      run: (tx, { id }) => {
        const task = tx.tasks.get(id);
        if (!task) return;
        const next = STATUSES[(STATUSES.indexOf(task.status) + 1) % STATUSES.length]!;
        tx.tasks.patch(id, { status: next });
      },
    },
    moveTaskToTop: {
      input: { id: text(), order: number() },
      run: (tx, { id, order }) => {
        tx.tasks.patch(id, { order });
      },
    },
    removeTask: {
      input: { id: text() },
      run: (tx, { id }) => {
        tx.tasks.delete(id);
      },
    },
    putStroke: {
      input: { id: text(), points: list(number()), stroke: number(2), color: choice(COLORS), fill: optional(choice(COLORS)), order: number() },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, points, stroke, color, fill, order }) => {
        tx.strokes.put({ id, points, stroke, color, fill, order });
      },
    },
    removeStroke: {
      input: { id: text() },
      run: (tx, { id }) => {
        tx.strokes.delete(id);
      },
    },
    putNote: {
      input: { id: text(), x: number(), y: number(), text: text(), size: choice(["sm", "md", "lg", "xl"], "md"), color: choice(COLORS) },
      run: (tx, row) => {
        tx.notes.put(row);
      },
    },
    clearCanvas: {
      run: (tx) => {
        for (const s of tx.strokes.all()) tx.strokes.delete(s.id);
        for (const n of tx.notes.all()) tx.notes.delete(n.id);
      },
    },
  },
});
