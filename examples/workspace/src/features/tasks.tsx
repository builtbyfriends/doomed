// Layer 4: Domain feature owning tasks, settings preferences, notifications, and command palette state.
import {
  Badge,
  CommandPalette,
  DataTable,
  feature,
  flag,
  Input,
  list,
  number,
  Press,
  record,
  SplitPane,
  Stack,
  Surface,
  Tabs,
  Text,
  text,
  Toaster,
  TreeView,
  type TreeNode,
} from "doomed";
import { PriorityPicker } from "../components/PriorityPicker";

const Task = record({
  id: text(),
  title: text(),
  priority: text("medium"),
  points: number(3),
  dueDate: text("2026-06-15"),
  done: flag(false),
});

const ToastItem = record({
  id: text(),
  message: text(),
});

const INITIAL_TASKS = [
  { id: "t1", title: "Ship deterministic gesture arena", priority: "urgent", points: 5, dueDate: "2026-06-12", done: false },
  { id: "t2", title: "Add browser URL history sync", priority: "high", points: 3, dueDate: "2026-06-18", done: false },
  { id: "t3", title: "Publish interaction authoring skill", priority: "medium", points: 2, dueDate: "2026-06-22", done: true },
];

const PROJECT_TREE: TreeNode[] = [
  {
    id: "product",
    label: "Product",
    children: [
      { id: "runtime", label: "Runtime Kernel" },
      { id: "kit", label: "Primitive Kit" },
    ],
  },
  { id: "docs", label: "Docs & Skills" },
];

export const Tasks = feature("tasks", {
  state: {
    items: { ...list(Task), first: INITIAL_TASKS },
    draft: text(""),
    selectedId: text("t1"),
    folder: text("product"),
    paletteOpen: flag(false),
    autoSave: flag(true),
    compactMode: flag(false),
    sprintCapacity: number(15),
    volume: number(60),
    releaseDate: text("2026-06-20"),
    toasts: list(ToastItem),
  },
  actions: {
    setDraft: { input: { value: text() }, run: (s, { value }) => { s.draft = value; } },
    addTask: {
      run: (s, _, { uid }) => {
        const title = s.draft.trim();
        if (!title) return;
        const id = uid();
        s.items.push({ id, title, priority: "medium", points: 2, dueDate: s.releaseDate, done: false });
        s.draft = "";
        s.selectedId = id;
        s.toasts.push({ id: uid(), message: `Created ${title}` });
      },
    },
    selectTask: { input: { id: text() }, run: (s, { id }) => { s.selectedId = id; } },
    setPriority: {
      input: { id: text(), priority: text() },
      run: (s, { id, priority }) => {
        const item = s.items.find((t) => t.id === id);
        if (item) item.priority = priority;
      },
    },
    setFolder: { input: { id: text() }, run: (s, { id }) => { s.folder = id; } },
    togglePalette: { run: (s) => { s.paletteOpen = !s.paletteOpen; } },
    closePalette: { run: (s) => { s.paletteOpen = false; } },
    setAutoSave: { input: { value: flag() }, run: (s, { value }) => { s.autoSave = value; } },
    setCompactMode: { input: { value: flag() }, run: (s, { value }) => { s.compactMode = value; } },
    setCapacity: { input: { value: number() }, run: (s, { value }) => { s.sprintCapacity = Math.max(1, Math.min(50, value)); } },
    setVolume: { input: { value: number() }, run: (s, { value }) => { s.volume = Math.max(0, Math.min(100, value)); } },
    setReleaseDate: { input: { date: text() }, run: (s, { date }) => { s.releaseDate = date; } },
    dismissToast: {
      input: { id: text() },
      run: (s, { id }) => {
        s.toasts = s.toasts.filter((t) => t.id !== id);
      },
    },
  },
  shortcuts: {
    "mod+k": (_s, a) => a.togglePalette(),
  },
  checks: {
    "sprint capacity stays within bounds": (s) => s.sprintCapacity >= 1 && s.sprintCapacity <= 50,
    "volume stays within 0..100": (s) => s.volume >= 0 && s.volume <= 100,
    "every task has a non-empty title": (s) => s.items.every((t) => t.title.trim().length > 0),
  },
  view: (s, a) => {
    const active = s.items.find((t) => t.id === s.selectedId) ?? s.items[0];
    return (
      <Stack gap="md" label="Workspace Inbox">
        <Stack direction="row" gap="sm" align="center">
          <Input
            id="new-task-input"
            label="New Task"
            placeholder="Add a task..."
            value={s.draft}
            onChange={(value) => a.setDraft({ value })}
            onSubmit={() => a.addTask()}
          />
          <Press id="add-task-btn" label="Add Task" color="accent" onPress={() => a.addTask()} />
          <Press id="open-palette-btn" label="Command Palette" variant="outline" onPress={() => a.togglePalette()} />
        </Stack>

        <SplitPane
          id="inbox-split"
          label="Workspace Split"
          defaultSize={210}
          min={150}
          max={320}
          first={
            <Surface padding="sm" label="Folders">
              <TreeView
                id="folders-tree"
                label="Project Folders"
                nodes={PROJECT_TREE}
                defaultExpanded={["product"]}
                selectedId={s.folder}
                onSelect={(id) => a.setFolder({ id })}
              />
            </Surface>
          }
          second={
            <Tabs
              id="inbox-tabs"
              label="Task Views"
              defaultValue="table"
              items={[
                {
                  id: "table",
                  label: "Tasks",
                  content: (
                    <Stack gap="sm">
                      <DataTable
                        id="tasks-table"
                        label="Tasks Table"
                        selectable="single"
                        selected={active ? [active.id] : []}
                        onRowPress={(id) => a.selectTask({ id })}
                        columns={[
                          { key: "title", label: "Title", sortable: true },
                          { key: "priority", label: "Priority", sortable: true },
                          { key: "points", label: "Points", sortable: true },
                        ]}
                        rows={s.items}
                      />
                      {active && (
                        <Stack direction="row" gap="sm" align="center" label="Selected Task">
                          <Text weight="medium">{active.title}</Text>
                          <Badge label={active.priority} color={active.priority === "urgent" ? "danger" : "accent"} />
                          <PriorityPicker
                            id="active-priority"
                            label="Task Priority"
                            value={active.priority}
                            onChange={(priority) => a.setPriority({ id: active.id, priority })}
                          />
                        </Stack>
                      )}
                    </Stack>
                  ),
                },
                {
                  id: "summary",
                  label: "Summary",
                  content: (
                    <Text>{`${s.items.length} tasks tracked · release target ${s.releaseDate}`}</Text>
                  ),
                },
              ]}
            />
          }
        />

        <CommandPalette
          id="workspace-cmd"
          open={s.paletteOpen}
          onDismiss={() => a.closePalette()}
          groups={[
            {
              heading: "Tasks",
              items: [
                { id: "quick-add", label: "Create Quick Task", shortcut: "N", onSelect: () => { a.setDraft({ value: "Follow-up task" }); a.addTask(); } },
              ],
            },
          ]}
        />

        <Toaster
          id="workspace-toaster"
          toasts={s.toasts.map((t) => ({ id: t.id, message: t.message, color: "success" }))}
          onDismiss={(id) => a.dismissToast({ id })}
        />
      </Stack>
    );
  },
});
