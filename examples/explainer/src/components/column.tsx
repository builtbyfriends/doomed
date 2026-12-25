import { Canvas, type Drawing, Press, Scroll, Stack } from "doomed";
import { CHAPTERS } from "../lessons";
import { textOf, paragraphsOf } from "../lessons/words";
import { BAR, type Frame, PROMPT, type Row, rowsOf, totalOf } from "../player/page";
import { drawTranscript, type Reading } from "../player/transcript";
import { dots } from "../stage/marks";
import { fade } from "../stage/motion";
import { small, squares } from "./parts";
import { colors } from "../colors";

/** The text of a section. Only the ones that change are drawn again. */
const Transcript = ({ row, width, reading, onPress }: { row: Row & { kind: "section" }; width: number; reading: Reading; onPress: () => void }) => (
  <Press label={paragraphsOf(row.section.text).flat().map(textOf).join(" ")} variant="ghost" flush onPress={onPress}>
    <Canvas plain label={row.section.id} width={width} height={row.height} shapes={[...drawTranscript(row.section, width, reading), { box: true, x: 0, y: row.height - 1, width, height: 1, color: "border" }]} />
  </Press>
);

const header = (row: Row & { kind: "group" }, chapter: number, width: number, y: number, section: number, done: readonly string[]): Drawing[] => {
  const { title, sections } = CHAPTERS[chapter]!.groups[row.group]!;
  const current = section - row.first;
  const isHere = current >= 0 && current < row.count;
  return [
    { box: true, x: 0, y, width, height: BAR, color: "background" },
    small(34, y + 17, title.toUpperCase(), isHere ? 0x9a9a9a : colors.dim),
    ...squares(width - 28, y + BAR / 2, row.count, (i) => done.includes(sections[i]!.id), current),
    { box: true, x: 0, y: y + BAR - 1, width, height: 1, color: "border" },
  ];
};

export interface ColumnProps {
  chapter: number;
  section: number;
  before: number;
  frame: Frame;
  reading: Reading;
  /** Milliseconds since people came to this section. */
  since: number;
  scroll: number;
  prompt?: { text: string; time: number };
  done: readonly string[];
  onSection: (index: number) => void;
  onScroll: (top: number) => void;
  onPrompt: () => void;
}

const REST: Reading = { at: 0, active: 0, playing: 0 };

export function Column({ chapter, section, before, frame, reading, since, scroll, prompt, done, onSection, onScroll, onPrompt }: ColumnProps) {
  const { width } = frame;
  // Only narrow windows have no room above the text, and those are mostly phones.
  const isTouch = frame.top === 0;
  const isStart = prompt?.text === "begin";
  const rows = rowsOf(chapter, frame, prompt && !isStart ? section : undefined);
  const groups = rows.filter((row) => row.kind === "group");
  const here = Math.max(0, groups.findLastIndex((row) => row.top <= scroll));
  const next = groups[here + 1];
  const pushed = next ? Math.min(0, next.top - scroll - BAR) : 0;
  // Then the header of the first group is above the part that scrolls, and no longer in it. The rest doesn't move.
  const isStuck = groups[0]!.top <= scroll;
  return (
    <Stack gap="none" height="fill">
      {isStart && prompt && <Prompt {...prompt} width={width} isTouch={isTouch} onPress={onPrompt} />}
      {isStuck && (
        <Canvas
          plain
          label={CHAPTERS[chapter]!.groups[here]!.title}
          width={width}
          height={BAR}
          shapes={[...header(groups[here]!, chapter, width, pushed, section, done), ...(next && pushed < 0 ? header(next, chapter, width, pushed + BAR, section, done) : [])]}
        />
      )}
      <Scroll label="Text" gap="none" scrollTop={scroll} onScroll={onScroll}>
        <Stack gap="none" minHeight={totalOf(rows, frame) - (isStuck ? BAR : 0)}>
          {frame.top > 0 && <Canvas plain label="Points" width={width} height={frame.top} shapes={[...dots(width, frame.top - 1, 0.1, { x: width / 2, y: frame.top / 2, t: since }), { box: true, x: 0, y: frame.top - 1, width, height: 1, color: "border" }]} />}
          {rows.slice(isStuck ? 1 : 0).map((row) =>
            row.kind === "group" ? (
              <Canvas key={`group-${row.group}`} plain label={CHAPTERS[chapter]!.groups[row.group]!.title} width={width} height={BAR} shapes={header(row, chapter, width, 0, section, done)} />
            ) : row.kind === "prompt" ? (
              <Prompt key="prompt" text={prompt!.text} time={prompt!.time} width={width} isTouch={isTouch} onPress={onPrompt} />
            ) : (
              <Transcript
                key={row.section.id}
                row={row}
                width={width}
                reading={row.index === section ? reading : row.index === before && since < 400 ? { ...REST, at: 1e9, active: 1 - fade(since, 0) } : REST}
                onPress={() => onSection(row.index)}
              />
            ),
          )}
        </Stack>
      </Scroll>
    </Stack>
  );
}

/** Says that Space goes on. It lights up when it comes, and then a bit again and again. */
function Prompt({ text, time, width, isTouch, onPress }: { text: string; time: number; width: number; isTouch: boolean; onPress: () => void }) {
  const key = 58;
  const left = width / 2 - (42 + key + 8 + (text.length + 3) * 8.4) / 2;
  return (
    <Press label={`Press Space to ${text}`} variant="ghost" flush onPress={onPress}>
      <Canvas
        plain
        label={text}
        width={width}
        height={PROMPT}
        shapes={[
          { box: true, x: 0, y: 0, width, height: PROMPT - 1, color: 0xffffff, alpha: Math.max(0.12 * (1 - fade(time, 0, 1500)), 0.05 * (0.5 - Math.cos((time / 5000) * Math.PI * 2) / 2)) },
          ...(isTouch
            ? [small(width / 2, 15, `Tap here to ${text}`, colors.soft, { align: "center" })]
            : [
                small(left, 15, "Press"),
                { box: true as const, x: left + 50, y: 11, width: key, height: 22, color: 0x262626, border: "border" as const },
                small(left + 50 + key / 2, 15, "SPACE", colors.bright, { align: "center" }),
                small(left + 58 + key, 15, `to ${text}`),
              ]),
          { box: true, x: 0, y: PROMPT - 1, width, height: 1, color: "border" },
        ]}
      />
    </Press>
  );
}
