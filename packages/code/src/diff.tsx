import { defineInteraction, list, type Node, number, Press, Stack, Surface, Text } from "doomed";
import { type CodeRun, type Highlighter, plainLines } from "./highlight";
import { type Changes, changesOf, type Content, type Fold, inOneColumn, type Line, type Pair } from "./rows";

export type DiffSide = "before" | "after";

/** Something under a line, such as a comment or an input to write one. */
export interface DiffNote {
  /** `after` if it's left out. */
  side?: DiffSide;
  line: number;
  content: Node;
}

export type DiffProps = Content & {
  key?: string | number;
  /** The path if it's left out. Two diffs of one file on a screen need different ones. */
  id?: string;
  /** The file's name. It also says which language the code is. */
  path: string;
  /** From `highlighter()`. Without it, the code has no colors. */
  code?: Highlighter;
  /** `split` has the old file on the left and the new one on the right. */
  layout?: "unified" | "split";
  /** How many lines around a change show. The others are folded. */
  context?: number;
  notes?: readonly DiffNote[];
  /** Makes the line numbers buttons. */
  onLine?: (at: { side: DiffSide; line: number }) => void;
};

/**
 * What changed in a file, from its content `before` and `after`, or from a Git `patch`.
 *
 * ```tsx
 * <Diff path="src/tax.ts" before={s.before} after={s.after} code={code} onLine={(at) => a.comment(at)} />
 * ```
 */
export const Diff = (props: DiffProps): Node => <DiffView {...props} id={props.id ?? props.path} />;

interface Side {
  side: DiffSide;
  line: Line;
  runs: CodeRun[];
}

/** The last results, because folding shows the same content again. */
const kept = new Map<string, Changes>();
function keptChanges(path: string, content: Content, context?: number): Changes {
  const key = JSON.stringify([path, content.before, content.after, content.patch, context]);
  const changes = kept.get(key) ?? changesOf(path, content, context);
  kept.delete(key);
  kept.set(key, changes);
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return changes;
}

const signalOf = (side: DiffSide) => (side === "after" ? "success" : "danger");
const toneOf = (type: Pair["type"], side: DiffSide) => (type === "same" ? "surface" : signalOf(side));

const DiffView = defineInteraction("diff", {
  description: "Changes in a file. Folded lines can be opened.",
  state: { opened: list(number()) },
  transitions: {
    open: (s, { fold }: { fold: number }) => {
      if (!s.opened.includes(fold)) s.opened.push(fold);
    },
  },
  view: (s, send, props: DiffProps & { id: string }) => {
    const { path, code, layout = "unified", notes = [], onLine } = props;
    const changes = keptChanges(path, props as Content, props.context);
    const colored = (lines: string[]) => (code ? code.lines(path, lines.join("\n")) : plainLines(lines.join("\n")));
    const [before, after] = [colored(changes.before), colored(changes.after)];

    const noteAt = new Map<string, Node[]>();
    for (const { side = "after", line, content } of notes) {
      const key = `${side} ${line}`;
      noteAt.set(key, [...(noteAt.get(key) ?? []), content]);
    }
    const notesOf = (pair: Pair) => [
      ...((pair.before && noteAt.get(`before ${pair.before.number}`)) ?? []),
      ...((pair.after && noteAt.get(`after ${pair.after.number}`)) ?? []),
    ];

    let last = 0;
    for (const row of changes.rows) {
      const line = row.type === "fold" ? row.lines?.at(-1) : row;
      last = Math.max(last, line?.before?.number ?? 0, line?.after?.number ?? 0);
    }
    const digits = String(last).length;

    const numberOf = (line: Line | undefined) => String(line?.number ?? "").padStart(digits);
    const gutter = (type: Pair["type"], { side, line }: Pick<Side, "side" | "line">, shown: string) => {
      // `muted` isn't readable on every row with a color.
      const content = <Text mono size="sm" color={type === "same" ? "muted" : signalOf(side)}>{shown}</Text>;
      if (!onLine) return content;
      return (
        <Press flush variant="ghost" label={`${side === "before" ? "Old line" : "Line"} ${line.number}`} onPress={() => onLine({ side, line: line.number })}>
          {content}
        </Press>
      );
    };
    const codeOf = (runs: CodeRun[]) => (
      <Stack width="fill">
        <Text mono size="sm" color="text">{runs.length > 0 ? runs.map(({ text, color }) => (color ? <Text color={color}>{text}</Text> : text)) : " "}</Text>
      </Stack>
    );
    const signOf = (type: Pair["type"], side: DiffSide) => (type === "same" ? " " : side === "after" ? "+" : "-");

    const unified = (pair: Pair) => {
      const side: DiffSide = pair.after ? "after" : "before";
      const line = pair[side]!;
      return (
        <Surface color={toneOf(pair.type, side)} padding="none" radius="none" border="none">
          <Stack direction="row" gap="none" align="start">
            {gutter(pair.type, { side, line }, ` ${numberOf(pair.before)} ${numberOf(pair.after)} ${signOf(pair.type, side)} `)}
            {codeOf((side === "after" ? after : before)[line.index] ?? [])}
          </Stack>
        </Surface>
      );
    };
    const half = (pair: Pair, side: DiffSide) => {
      const line = pair[side];
      return (
        <Surface color={line ? toneOf(pair.type, side) : "surfaceLow"} width="fill" height="fill" padding="none" radius="none" border="none">
          {line ? (
            <Stack direction="row" gap="none" align="start">
              {gutter(pair.type, { side, line }, ` ${numberOf(line)} ${signOf(pair.type, side)} `)}
              {codeOf((side === "after" ? after : before)[line.index] ?? [])}
            </Stack>
          ) : (
            <Text mono size="sm"> </Text>
          )}
        </Surface>
      );
    };

    const draw = (pairs: Pair[]) =>
      (layout === "split" ? pairs : inOneColumn(pairs)).map((pair) => {
        const under = notesOf(pair);
        const key = `${pair.before?.number ?? ""}:${pair.after?.number ?? ""}`;
        return (
          <Stack key={key} gap="none">
            {layout === "split" ? <Stack direction="row" gap="none">{half(pair, "before")}{half(pair, "after")}</Stack> : unified(pair)}
            {under.length > 0 && <Surface padding="sm" radius="none"><Stack gap="sm">{under}</Stack></Surface>}
          </Stack>
        );
      });

    const drawFold = (fold: Fold) => {
      const label = `${fold.count} unchanged line${fold.count === 1 ? "" : "s"}`;
      return (
        <Surface key={`fold:${fold.id}`} color="surfaceLow" padding="none" radius="none" border="none">
          {fold.lines ? (
            <Press compact variant="ghost" width="fill" label={`Show ${label}`} onPress={() => send.open({ fold: fold.id })}>
              <Text size="sm" color="muted">{`Show ${label}`}</Text>
            </Press>
          ) : (
            <Surface color="surfaceLow" padding="xs" radius="none" border="none"><Text size="sm" color="muted">{label}</Text></Surface>
          )}
        </Surface>
      );
    };

    const drawn: Node[] = [];
    let together: Pair[] = [];
    const flush = () => {
      if (together.length > 0) drawn.push(draw(together));
      together = [];
    };
    for (const row of changes.rows) {
      if (row.type !== "fold") together.push(row);
      // A note never hides in a fold.
      else if (row.lines && (s.opened.includes(row.id) || row.lines.some((pair) => notesOf(pair).length > 0))) together.push(...row.lines);
      else {
        flush();
        drawn.push(drawFold(row));
      }
    }
    flush();

    return (
      <Surface id={props.id} label={path} padding="none" radius="none">
        <Stack gap="none">
          <Surface color="surfaceHigh" padding="sm" radius="none" border="none">
            <Stack direction="row" spread>
              <Text mono size="sm" weight="medium">{path}</Text>
              <Text mono size="sm"><Text color="success">{`+${changes.added}`}</Text> <Text color="danger">{`-${changes.removed}`}</Text></Text>
            </Stack>
          </Surface>
          <Stack gap="none" roving={onLine && "vertical"}>
            {drawn.length > 0 ? drawn : <Surface padding="sm" radius="none" border="none"><Text size="sm" color="muted">No changes</Text></Surface>}
          </Stack>
        </Stack>
      </Surface>
    );
  },
});
