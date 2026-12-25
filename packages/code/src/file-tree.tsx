import { FileTree as PierreTree } from "@pierre/trees";
import { defineInteraction, flag, Icon, Input, type KeyEvent, list, type Node, optional, Press, Stack, Text, text } from "doomed";

type Status = "added" | "deleted" | "ignored" | "modified" | "renamed" | "untracked";
export interface TreeFile {
  path: string;
  /** What Git says about it. */
  status?: Status;
}

export interface FileTreeProps {
  key?: string | number;
  id: string;
  label: string;
  /** Paths with `/` between the names. A list that is the same object as last time is faster. */
  files: readonly (string | TreeFile)[];
  selected?: string | null;
  onSelect?: (path: string) => void;
  /** Shows an input that filters the files. */
  search?: boolean;
  /** Which folders are open at first. */
  open?: "all" | "none";
}

const SIGNS: Record<Status, [sign: string, color: "success" | "danger" | "warning" | "info" | "muted"]> = {
  added: ["A", "success"],
  untracked: ["U", "success"],
  modified: ["M", "warning"],
  renamed: ["R", "info"],
  deleted: ["D", "danger"],
  ignored: ["I", "muted"],
};

interface Known {
  tree: PierreTree;
  status: Map<string, Status>;
  /** Folders with a change in them. */
  changed: Set<string>;
  allOpen: readonly string[];
}
const known = new WeakMap<readonly (string | TreeFile)[], Known>();

function treeOf(files: FileTreeProps["files"]): Known {
  let found = known.get(files);
  if (!found) {
    const [status, changed] = [new Map<string, Status>(), new Set<string>()];
    for (const file of files) {
      if (typeof file === "string" || !file.status) continue;
      status.set(file.path, file.status);
      if (file.status === "ignored") continue;
      for (let end = file.path.lastIndexOf("/"); end > 0; end = file.path.lastIndexOf("/", end - 1)) changed.add(file.path.slice(0, end + 1));
    }
    const tree = new PierreTree({
      paths: files.map((file) => (typeof file === "string" ? file : file.path)),
      initialExpansion: "open",
      flattenEmptyDirectories: true,
      fileTreeSearchMode: "hide-non-matches",
    });
    known.set(files, (found = { tree, status, changed, allOpen: [...tree.getExpandedPaths()] }));
  }
  return found;
}

/** Pierre's tree keeps what is open and searched. Setting both each time makes the rows depend on nothing else. */
function rowsOf({ tree }: Known, open: readonly string[], query: string) {
  tree.setSearch(null);
  tree.setExpandedPaths([...open]);
  if (query) {
    tree.setSearch(query);
    if (tree.getSearchMatchingPaths().length === 0) return [];
  }
  const count = tree.getVisibleCount();
  return count === 0 ? [] : tree.getVisibleRows(0, count - 1);
}

/**
 * Files in their folders, with search and Git status.
 *
 * ```tsx
 * <FileTree id="files" label="Files" search files={s.files} selected={s.path} onSelect={(path) => a.show({ path })} />
 * ```
 */
export const FileTree = /* @__PURE__ */ defineInteraction("file-tree", {
  description: "Files in their folders. ArrowRight and ArrowLeft open and close folders.",
  state: { opened: list(text()), changed: flag(false), query: text(), active: optional(text()) },
  transitions: {
    setOpen: (s, { opened, active }: { opened: string[]; active: string }) => {
      s.opened = opened;
      s.changed = true;
      s.active = active;
    },
    focus: (s, { active }: { active: string }) => { s.active = active; },
    search: (s, { query }: { query: string }) => { s.query = query; },
  },
  view: (s, send, props: FileTreeProps): Node => {
    const tree = treeOf(props.files);
    const opened: readonly string[] = s.changed ? s.opened : props.open === "none" ? [] : tree.allOpen;
    const rows = rowsOf(tree, opened, s.query);
    const active = rows.find(({ path }) => path === s.active) ?? rows.find(({ path }) => path === props.selected) ?? rows[0];
    const idOf = (path: string) => `${props.id}-${path}`;
    const setOpen = (path: string, open: boolean) =>
      send.setOpen({ active: path, opened: open ? [...opened.filter((other) => other !== path), path] : opened.filter((other) => other !== path) });

    const onKey = ({ key }: KeyEvent) => {
      if (!active) return;
      const at = rows.indexOf(active);
      const move = (to: number) => {
        const row = rows[Math.max(0, Math.min(rows.length - 1, to))]!;
        send.focus({ active: row.path });
        return true;
      };
      const isFolder = active.kind === "directory";
      if (key === "ArrowDown") return move(at + 1);
      if (key === "ArrowUp") return move(at - 1);
      if (key === "Home") return move(0);
      if (key === "End") return move(rows.length - 1);
      if (key === "ArrowRight" && isFolder) return active.isExpanded ? move(at + 1) : (setOpen(active.path, true), true);
      if (key === "ArrowLeft") {
        if (isFolder && active.isExpanded && !s.query) return setOpen(active.path, false), true;
        const parent = active.ancestorPaths.at(-1);
        const above = rows.findIndex(({ path }) => path === parent);
        return above === -1 ? undefined : move(above);
      }
    };

    return (
      <Stack gap="xs">
        {props.search && <Input label={`Search ${props.label.toLowerCase()}`} value={s.query} onChange={(query) => send.search({ query })} />}
        <Stack id={props.id} label={props.label} gap="none" a11y={{ role: "tree" }} roving="vertical" active={active && idOf(active.path)} onKey={onKey}>
          {rows.map((row) => {
            const isFolder = row.kind === "directory";
            const name = row.flattenedSegments?.map((segment) => segment.name).join("/") ?? row.name;
            const status = tree.status.get(row.path);
            const [sign, color] = status ? SIGNS[status] : [];
            const depth = "  ".repeat(row.depth);
            return (
              <Press
                key={row.path}
                id={idOf(row.path)}
                label={row.path}
                compact
                variant="ghost"
                width="fill"
                selected={row.path === props.selected}
                a11y={{ role: "treeitem", level: row.depth + 1, ...(isFolder && { expanded: row.isExpanded }) }}
                onPress={() => {
                  if (isFolder) return setOpen(row.path, !row.isExpanded);
                  send.focus({ active: row.path });
                  props.onSelect?.(row.path);
                }}
              >
                <Stack direction="row" gap="xs" align="center">
                  {depth && <Text mono size="sm">{depth}</Text>}
                  <Icon name={isFolder ? (row.isExpanded ? "chevronDown" : "chevronRight") : "file"} size={16} color="muted" />
                  <Stack width="fill"><Text size="sm" truncate color={status === "ignored" ? "muted" : "text"}>{name}</Text></Stack>
                  {sign && <Text mono size="sm" color={row.path === props.selected ? "text" : color}>{sign}</Text>}
                  {isFolder && !row.isExpanded && tree.changed.has(row.path) && <Icon name="dot" size={16} color="warning" />}
                </Stack>
              </Press>
            );
          })}
          {rows.length === 0 && <Text size="sm" color="muted">{s.query ? `No files match "${s.query}"` : "No files"}</Text>}
        </Stack>
      </Stack>
    );
  },
});
