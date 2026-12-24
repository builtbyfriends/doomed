// Focused Layer 3 Data & Display Storybook canvases.
import {
  Avatar,
  Badge,
  Banner,
  DataTable,
  EmptyState,
  FieldRow,
  Listbox,
  Meter,
  Progress,
  ReorderList,
  SplitPane,
  Stack,
  Surface,
  Text,
  TreeView,
  VirtualList,
  type TreeNode,
} from "doomed";
import type { StoryRenderProps } from "./FoundationsStories";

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

export function DataStory({ storyId, preset, multi, orientation, tone, s, a }: StoryRenderProps) {
  if (storyId === "display-kit") {
    const meterVal = preset === "Optimal (25%)" ? 25 : preset === "Critical (92%)" ? 92 : s.volume;
    return (
      <Stack gap="md">
        <Stack direction="row" gap="sm" align="center">
          <Avatar id="sb-av-ada" name="Ada Lovelace" color="accent" />
          <Avatar id="sb-av-alan" name="Alan Turing" color="info" />
          <Badge label="accent" color="accent" />
          <Badge label="info" color="info" />
          <Badge label="success" color="success" />
          <Badge label="warning" color="warning" />
          <Badge label="danger" color="danger" />
        </Stack>
        <Banner
          title="Live Token Banner"
          message={s.bannerAck ? "Acknowledged! Click again to reset." : "Inherits WCAG AA contrast automatically."}
          color={s.bannerAck ? "success" : tone}
          action={{ label: s.bannerAck ? "Reset Banner" : "Acknowledge", onPress: () => a.ackBanner() }}
        />
        <Stack direction="row" gap="lg" align="center">
          <Progress label="Build Progress" value={meterVal} max={100} width={220} color={tone} />
          <Meter id="sb-meter" label="CPU Load" value={meterVal} min={0} max={100} low={35} high={80} optimum={20} width={220} />
        </Stack>
        <FieldRow label="Active Role & Plan" value={`${s.role} · ${s.plan}`} />
        <EmptyState title="EmptyState Preview" detail="Zero-data placeholder with clear visual hierarchy." />
      </Stack>
    );
  }

  if (storyId === "data-table") {
    const mode = preset === "Single Select" ? "single" : "multiple";
    return (
      <Stack gap="sm">
        <DataTable
          id="sb-table"
          label="Components Table"
          selectable={mode}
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
          {s.selectedRows.length > 0 ? `Selected rows (${mode}): ${s.selectedRows.join(", ")}` : `Selected rows (${mode}): none`}
        </Text>
      </Stack>
    );
  }

  if (storyId === "tree-listbox") {
    const lbMode = preset === "Single Listbox" ? "single" : multi ? "multiple" : "multiple";
    return (
      <Stack direction="row" gap="lg" align="start">
        <Surface color="surface" padding="sm" label="Tree Pane">
          <TreeView
            id="sb-tree"
            label="Monorepo Tree"
            nodes={TREE_NODES}
            selectedId={s.activeNode}
            onSelect={(id) => a.setNode({ id })}
          />
        </Surface>
        <Stack gap="xs" width="fill">
          <Listbox
            id="sb-listbox"
            label="Palette Tokens"
            mode={lbMode}
            selected={s.selectedColors}
            onSelectionChange={(ids) => a.setColors({ ids })}
            options={[
              { id: "indigo", label: "Indigo" },
              { id: "emerald", label: "Emerald" },
              { id: "amber", label: "Amber" },
              { id: "crimson", label: "Crimson" },
            ]}
          />
          <Text size="xs" mono color="muted">{`Tree: ${s.activeNode} · Listbox: ${s.selectedColors.join(", ")}`}</Text>
        </Stack>
      </Stack>
    );
  }

  if (storyId === "reorder-split") {
    return (
      <Stack gap="md">
        <SplitPane
          id="sb-split"
          label="Resizable Split"
          direction={orientation}
          defaultSize={240}
          min={150}
          max={420}
          onResize={(size) => a.setSplit({ size })}
          first={
            <Surface color="surface" padding="sm" label="First Pane">
              <Text size="sm">{`Primary Pane (${s.splitWidth}px)`}</Text>
            </Surface>
          }
          second={
            <Surface color="surface" padding="sm" label="Reorder Pane">
              <ReorderList
                id="sb-reorder"
                label="Stack Layers"
                items={s.order.map((label: string) => ({ id: label, label }))}
                onReorder={(next) => a.setOrder({ items: next.map((x) => x.label) })}
              />
            </Surface>
          }
        />
      </Stack>
    );
  }

  // virtual-list
  return (
    <Stack gap="xs">
      <Text size="sm" weight="medium">{`VirtualList (10,000 rows · scrollTop=${Math.round(s.vScrollTop)}px)`}</Text>
      <VirtualList
        id="sb-vlist"
        label="Ten Thousand Rows"
        count={10_000}
        itemHeight={28}
        height={220}
        overscan={3}
        onScroll={(top) => a.setVScroll({ top })}
        renderItem={(idx) => <Text size="xs" mono>{`Virtual Item #${idx}`}</Text>}
      />
    </Stack>
  );
}
