// The contents of a book as a tree with page numbers.
import { feature, Scroll, Stack, Text, text, TreeView } from "doomed";
import { Column } from "../../components/parts";

const chapter = (n: number, label: string, page: number) => ({ id: `ch-${n}`, label: `${n}  ${label}`, detail: String(page) });
const CONTENTS = [
  { id: "part-1", label: "Part one: Coast", detail: "1", children: [chapter(1, "The Survey Ship", 3), chapter(2, "Soundings", 27), chapter(3, "A Map of Fog", 52)] },
  { id: "part-2", label: "Part two: Interior", detail: "81", children: [chapter(4, "Salt Roads", 83), chapter(5, "The Borderless Room", 118)] },
  { id: "part-3", label: "Part three: Return", detail: "151", children: [chapter(6, "Homecoming Charts", 153), chapter(7, "Legend and Scale", 189)] },
];

export const BookContents = feature("collections-book-contents", {
  state: { at: text("ch-2") },
  actions: { open: { input: { id: text() }, run: (s, { id }) => { s.at = id; } } },
  view: (s, a) => (
    <Column maxWidth={262}>
      <Stack gap="none"><Text size="lg" serif>The Cartographer’s Daughter</Text><Text size="xs" color="muted">Ines Varga · 204 pages</Text></Stack>
      <Scroll label="Pages" maxHeight={104}>
        <TreeView id="book" label="Contents" nodes={CONTENTS} defaultExpanded={["part-1"]} selectedId={s.at} onSelect={(id) => a.open({ id })} />
      </Scroll>
    </Column>
  ),
});
