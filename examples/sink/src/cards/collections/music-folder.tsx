// A tree of files, with what is known about the chosen one next to it.
import { feature, Scroll, Stack, Text, text, TreeView, type TreeNode } from "doomed";
import { IconTile } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const file = (id: string, kind: string, size: string, details: string) => ({ id, kind, size, details });
const FILES = [
  file("Music/Albums/Marsh Radio/01 Reedbed.flac", "FLAC audio", "38.4 MB", "4:12 · 24-bit / 96 kHz"),
  file("Music/Albums/Marsh Radio/02 Heron Call.flac", "FLAC audio", "41.9 MB", "4:37 · 24-bit / 96 kHz"),
  file("Music/Albums/Marsh Radio/03 Peat Fire.flac", "FLAC audio", "29.2 MB", "3:15 · 24-bit / 96 kHz"),
  file("Music/Albums/Marsh Radio/cover.jpg", "JPEG image", "1.2 MB", "1400 × 1400"),
  file("Music/Albums/Quiet Hours/01 Vespers.flac", "FLAC audio", "33.0 MB", "3:48 · 16-bit / 44.1 kHz"),
  file("Music/Albums/Quiet Hours/02 Night Porter.flac", "FLAC audio", "45.7 MB", "5:02 · 16-bit / 44.1 kHz"),
  file("Music/Playlists/Gym rotation.m3u", "Playlist", "2 KB", "42 tracks"),
  file("Audiobooks/The Iron Atlas/Part 1.m4b", "Audiobook", "212 MB", "6 h 41 min"),
  file("Audiobooks/The Iron Atlas/Part 2.m4b", "Audiobook", "188 MB", "5 h 57 min"),
  file("Books/Winter Botany.epub", "EPUB book", "3.8 MB", "312 pages"),
  file("Books/Field Guide to Moss.pdf", "PDF document", "18.1 MB", "96 pages"),
];
const ICONS: Record<string, SinkIcon> = { flac: "file-audio", m4b: "file-audio", jpg: "file-image", pdf: "file-pdf", epub: "book-open-text" };
const iconOf = (id: string): SinkIcon => ICONS[id.split(".").at(-1)!] ?? (id.includes(".") ? "file-text" : "folder");

interface Folder extends TreeNode { children: Folder[] }
/** Folders and files from the paths. */
function treeOf(paths: string[]): Folder[] {
  const top: Folder[] = [];
  for (const path of paths) {
    let level = top;
    path.split("/").forEach((label, depth, all) => {
      const id = all.slice(0, depth + 1).join("/");
      let node = level.find((other) => other.id === id);
      if (!node) level.push((node = { id, label, icon: iconOf(id), children: [] }));
      level = node.children;
    });
  }
  return top;
}
const TREE = treeOf(FILES.map(({ id }) => id));
const inside = (id: string, nodes: Folder[] = TREE): number => {
  for (const node of nodes) {
    if (node.id === id) return node.children.length;
    if (id.startsWith(`${node.id}/`)) return inside(id, node.children);
  }
  return 0;
};

export const MusicFolder = feature("collections-music-folder", {
  state: { selected: text("Music/Albums/Marsh Radio/02 Heron Call.flac") },
  actions: { select: { input: { id: text() }, run: (s, { id }) => { s.selected = id; } } },
  view: (s, a) => {
    const path = s.selected.split("/");
    const known = FILES.find(({ id }) => id === s.selected) ?? { kind: "Folder", size: `${inside(s.selected)} items`, details: "" };
    return (
      <Stack direction="row" gap="lg" divided>
        <Stack width="fill">
          <Scroll label="Folders" maxHeight={196}>
            <TreeView id="music-files" label="Library folders" nodes={TREE} defaultExpanded={["Music", "Music/Albums", "Music/Albums/Marsh Radio"]} color="accent" selectedId={s.selected} onSelect={(id) => a.select({ id })} />
          </Scroll>
        </Stack>
        <Stack width="fill" gap="xs">
          <IconTile name={iconOf(s.selected)} size={40} />
          <Stack gap="none">
            <Text size="lg" serif role="status">{path.at(-1)!}</Text>
            <Text size="xs" color="muted">{path.slice(0, -1).join(" / ") || "Library"}</Text>
          </Stack>
          {[["Kind", known.kind], ["Size", known.size], ["Details", known.details]].map(([name, value]) => value && <Stack key={name} direction="row" gap="sm"><Text size="xs" color="muted">{name!}</Text><Text size="xs" mono={name !== "Kind"}>{value}</Text></Stack>)}
        </Stack>
      </Stack>
    );
  },
});
