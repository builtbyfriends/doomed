// Layer 3C feature: DataTable, Listbox, TreeView, ReorderList, SplitPane, and live 10k-row VirtualList.
import {
  Card,
  DataTable,
  feature,
  list,
  Listbox,
  number,
  ReorderList,
  SplitPane,
  Stack,
  Surface,
  Text,
  text,
  TreeView,
  VirtualList,
  type TreeNode,
} from "doomed";

const TABLE_ROWS = [
  { id: "r1", title: "Gesture Arena", category: "Layer 1", points: 8 },
  { id: "r2", title: "defineInteraction", category: "Layer 2", points: 13 },
  { id: "r3", title: "VirtualList", category: "Layer 3", points: 5 },
  { id: "r4", title: "createRouter", category: "Layer 5", points: 3 },
];

const TREE_NODES: TreeNode[] = [
  {
    id: "pkg",
    label: "Packages",
    children: [
      { id: "core", label: "doomed-core" },
      { id: "kit", label: "doomed-kit" },
    ],
  },
  {
    id: "examples",
    label: "Examples",
    children: [
      { id: "play", label: "playground" },
      { id: "ws", label: "workspace" },
    ],
  },
];

export const DataShowcase = feature("data", {
  state: {
    selectedRows: list(text()),
    selectedColors: { ...list(text()), first: ["indigo"] },
    activeNode: text("pkg"),
    order: { ...list(text()), first: ["1. Foundations", "2. Behaviors", "3. Primitives", "4. Screens"] },
    splitWidth: number(220),
    vScrollTop: number(0),
  },
  actions: {
    setRows: { input: { ids: list(text()) }, run: (s, { ids }) => { s.selectedRows = ids; } },
    setColors: { input: { ids: list(text()) }, run: (s, { ids }) => { s.selectedColors = ids; } },
    setNode: { input: { id: text() }, run: (s, { id }) => { s.activeNode = id; } },
    setOrder: { input: { items: list(text()) }, run: (s, { items }) => { s.order = items; } },
    setSplit: { input: { size: number() }, run: (s, { size }) => { s.splitWidth = size; } },
    setVScroll: { input: { top: number() }, run: (s, { top }) => { s.vScrollTop = top; } },
  },
  view: (s, a) => (
    <Stack gap="md" label="Layer 3C Data">
      <Card title="DataTable (Sortable + Multi-Select)" subtitle="Click column headers to sort; click or Shift+Click rows to select">
        <DataTable
          id="pg-table"
          label="Components Table"
          selectable="multiple"
          selected={s.selectedRows}
          onSelectionChange={(ids) => a.setRows({ ids })}
          columns={[
            { key: "title", label: "Title", sortable: true },
            { key: "category", label: "Layer", sortable: true },
            { key: "points", label: "Points", sortable: true },
          ]}
          rows={TABLE_ROWS}
        />
        <Text size="xs" mono color="muted">
          {s.selectedRows.length > 0 ? `Selected rows: ${s.selectedRows.join(", ")}` : "Selected rows: none"}
        </Text>
      </Card>

      <Card title="SplitPane, TreeView & Listbox" subtitle="Drag the splitter or use Arrow keys; expand TreeView with ArrowRight/ArrowLeft">
        <SplitPane
          id="pg-split"
          label="Tree List Split"
          defaultSize={220}
          min={150}
          max={360}
          onResize={(size) => a.setSplit({ size })}
          first={
            <Surface color="surfaceLow" padding="xs" label="Tree Pane">
              <TreeView
                id="pg-tree"
                label="Monorepo Tree"
                nodes={TREE_NODES}
                selectedId={s.activeNode}
                onSelect={(id) => a.setNode({ id })}
              />
            </Surface>
          }
          second={
            <Stack gap="xs">
              <Listbox
                id="pg-listbox"
                label="Palette Tokens"
                mode="multiple"
                selected={s.selectedColors}
                onSelectionChange={(ids) => a.setColors({ ids })}
                options={[
                  { id: "indigo", label: "Indigo" },
                  { id: "emerald", label: "Emerald" },
                  { id: "amber", label: "Amber" },
                  { id: "crimson", label: "Crimson" },
                ]}
              />
              <Text size="xs" mono color="muted">{`Split: ${s.splitWidth}px · Tree: ${s.activeNode} · Listbox: ${s.selectedColors.join(", ")}`}</Text>
            </Stack>
          }
        />
      </Card>

      <Card title="ReorderList & 10,000-Row VirtualList" subtitle="Drag or Alt+ArrowUp/Down to reorder; scroll VirtualList to re-window live">
        <Stack direction="row" gap="md" align="start">
          <Stack gap="xs" width="fill">
            <Text size="sm" weight="medium">ReorderList (Alt+Arrow or Drag)</Text>
            <ReorderList
              id="pg-reorder"
              label="Stack Layers"
              items={s.order.map((label) => ({ id: label, label }))}
              onReorder={(next) => a.setOrder({ items: next.map((x) => x.label) })}
            />
          </Stack>
          <Stack gap="xs" width="fill">
            <Text size="sm" weight="medium">{`VirtualList (10,000 rows · scrollTop=${Math.round(s.vScrollTop)}px)`}</Text>
            <VirtualList
              id="pg-vlist"
              label="Ten Thousand Rows"
              count={10_000}
              itemHeight={28}
              height={140}
              overscan={2}
              onScroll={(top) => a.setVScroll({ top })}
              renderItem={(idx) => (
                <Text size="xs" mono>{`Virtual Item #${idx}`}</Text>
              )}
            />
          </Stack>
        </Stack>
      </Card>
    </Stack>
  ),
});
