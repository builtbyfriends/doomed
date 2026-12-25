import { Canvas, type Drawing, Press, Scroll, Stack } from "doomed";
import { CHAPTERS, sectionsOf } from "../lessons";
import { BAR, type Room } from "../player/page";
import { dots, glow, ring, waves } from "../stage/marks";
import { Button, icon, Line, progress, small } from "./parts";
import { colors } from "../colors";

const FACTS = ["No browser inside", "Updates without a restart", "Every action can be played again", "Works in a tunnel", "Written by agents, used by people", "This page is a Doomed app"];
const LETTER = 8.4;
const SPACE = 44;
const TAPE = FACTS.reduce((sum, fact) => sum + fact.length * LETTER + SPACE, 0);

/** The facts go by, and start again. */
function tape(width: number, t: number): Drawing[] {
  const drawings: Drawing[] = [];
  let x = -((t / 28) % TAPE);
  for (let i = 0; x < width; i++) {
    const fact = FACTS[i % FACTS.length]!;
    const size = fact.length * LETTER;
    if (x + size > 0) drawings.push(small(x, 17, fact, "muted"), { box: true, x: x + size + SPACE / 2 - 3, y: 21, width: 5, height: 5, color: colors.dim });
    x += size + SPACE;
  }
  for (let i = 0; i < 12; i++) {
    const alpha = 1 - i / 12;
    drawings.push(
      { box: true, x: i * 5, y: 0, width: 5, height: 46, color: "background", alpha },
      { box: true, x: width - (i + 1) * 5, y: 0, width: 5, height: 46, color: "background", alpha },
    );
  }
  return drawings;
}

interface HomeProps {
  room: Room;
  /** Milliseconds since the page opened. */
  time: number;
  done: readonly string[];
  onOpen: (chapter: number) => void;
  onSource: () => void;
}

export function Home({ room, time, done, onOpen, onSource }: HomeProps) {
  const width = Math.min(756, room.width) - 2;
  const title = width > 440 ? 200 : 150;
  const hero = room.height < 720 ? 280 : 368;
  const next = Math.max(0, CHAPTERS.findIndex((_, i) => sectionsOf(i).some(({ id }) => !done.includes(id))));
  const isStarted = done.length > 0;
  return (
    <Stack direction="row" gap="none" height="fill">
      <Line height={room.height} />
      <Stack gap="none" height="fill" width="fill" maxWidth={width}>
        <Stack direction="row" gap="none">
          <Canvas plain label="Doomed, explained" width={width - 112} height={BAR} shapes={[small(20, 17, "DOOMED, EXPLAINED", colors.bright, { bold: true })]} />
          <Line height={BAR} />
          <Button label="GitHub" onPress={onSource} width={111} shapes={[...icon("github", 24, 24), small(42, 17, "GITHUB")]} />
        </Stack>
        <Line width={width} />
        <Scroll label="Chapters" gap="none">
          <Canvas plain label="Facts about Doomed" width={width} height={46} shapes={tape(width, time)} />
          <Line width={width} />
          <Canvas
            plain
            label="Doomed"
            width={width}
            height={hero}
            shapes={[
              ...dots(width, hero, 0.1, { x: width / 2, y: hero / 2, t: time % 6000 }, { x: width / 2, y: hero / 2, radius: 105 }),
              ...waves(width / 2, hero / 2, 74, time),
              ...ring(width / 2, hero / 2, 98, "DOOMED > DOOMED > ", time, 17),
            ]}
          />
          <Line width={width} />
          <Canvas
            plain
            label="Lessons about Doomed that talk"
            width={width}
            height={80}
            shapes={[
              { box: true, x: 0, y: 0, width, height: 80, color: 0x080808 },
              { x: 22, y: 18, text: "Lessons about Doomed that talk", size: "md", mono: true, color: colors.bright },
              small(22, 46, width > 520 ? "Eleven minutes. Code and drawings move with each word." : "Code and drawings move with it."),
            ]}
          />
          <Line width={width} />
          <Stack
            direction="row"
            gap="none"
            end={[
              <Line key="line" height={BAR} />,
              <Button key="next" label={isStarted ? "Continue" : "Get started"} width={title} onPress={() => onOpen(next)} shapes={[small(18, 17, isStarted ? "CONTINUE" : "GET STARTED", colors.bright), ...icon("right", title - 24, 24)]} />,
            ]}
          >
            <Canvas plain label="Chapters" width={150} height={BAR} shapes={[small(22, 17, "C H A P T E R S")]} />
          </Stack>
          <Line width={width} />
          {CHAPTERS.map((chapter, index) => {
            const sections = sectionsOf(index);
            const finished = sections.filter(({ id }) => done.includes(id)).length;
            return (
              <Stack key={chapter.title} gap="none">
                <Press label={`${chapter.title}: ${chapter.about}`} variant="ghost" flush onPress={() => onOpen(index)}>
                  <Canvas
                    plain
                    label={chapter.title}
                    width={width}
                    height={104}
                    shapes={[
                      ...(finished === sections.length ? glow(width - 38, 28, 16, 16, 0x34d399, 0.6) : []),
                      { x: 22, y: 25, text: chapter.title, size: "lg", mono: true, color: 0xffffff },
                      small(22, 62, chapter.about),
                      ...progress(width - 30, 36, finished / sections.length),
                    ]}
                  />
                </Press>
                <Line width={width} />
              </Stack>
            );
          })}
        </Scroll>
        <Line width={width} />
        <Canvas plain label="How to start" width={width} height={BAR} shapes={[small(width / 2, 17, width > 520 ? "Press SPACE to start" : "Pick a chapter", "muted", { align: "center", alpha: 0.7 + 0.3 * Math.sin(time / 700) })]} />
      </Stack>
      <Line height={room.height} />
    </Stack>
  );
}
