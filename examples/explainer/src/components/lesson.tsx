import { Canvas, type Drawing, Stack } from "doomed";
import { CHAPTERS, sectionsOf } from "../lessons";
import type { Section } from "../lessons/types";
import { cueOf } from "../player/layout";
import { BAR, isLast, isNarrow, type Room } from "../player/page";
import { codeSize, drawCode, LARGE, SMALL } from "../stage/code";
import { enlarge, LARGER } from "../stage/place";
import { Column, type ColumnProps } from "./column";
import { Button, icon, Line, small } from "./parts";

/** The code or the drawing of a section, at a time in it. */
export function drawStage(section: Section, at: number, { width, height }: Room): { width: number; height: number; shapes: readonly Drawing[] } {
  const { stage } = section;
  const cue = cueOf(section);
  if ("draw" in stage) {
    const shapes = stage.draw(at, cue);
    if (width < stage.width * LARGER + 40 || height < stage.height * LARGER + 40) return { width: stage.width, height: stage.height, shapes };
    return { width: Math.round(stage.width * LARGER), height: Math.round(stage.height * LARGER), shapes: enlarge(shapes) };
  }
  const type = width < 640 ? SMALL : LARGE;
  return { ...codeSize(stage, cue, type), shapes: drawCode(stage, cue, at, type) };
}

const Stage = ({ section, at, room }: { section: Section; at: number; room: Room }) => {
  const { width, height, shapes } = drawStage(section, at, room);
  return (
    <Stack gap="none" height="fill" align="center" justify="center">
      <Canvas plain label={`Drawing for ${section.id}`} width={width} height={height} shapes={shapes} />
    </Stack>
  );
};

export interface LessonProps extends ColumnProps {
  room: Room;
  isPlaying: boolean;
  speed: number;
  onHome: () => void;
  onRestart: () => void;
  onToggle: () => void;
  onSpeed: () => void;
  onSource: () => void;
}

export function Lesson({ room, isPlaying, speed, onHome, onRestart, onToggle, onSpeed, onSource, ...column }: LessonProps) {
  const { chapter, section, frame, reading, onSection } = column;
  const { width } = frame;
  const all = sectionsOf(chapter);
  const current = all[section]!;
  const place = `${section + 1} / ${all.length}`;

  const top = (
    <Stack direction="row" gap="none">
      <Button label="All chapters" onPress={onHome} shapes={icon("home", 24, 24)} />
      <Canvas plain label={CHAPTERS[chapter]!.title} width={width - BAR - 64} height={BAR} shapes={[small((width - BAR - 64) / 2 + 8, 15, CHAPTERS[chapter]!.title.toUpperCase(), 0xbdbdbd, { align: "center", bold: true })]} />
      <Button label={`Speed: ${speed}`} width={64} onPress={onSpeed} shapes={[small(48, 15, `${speed}×`, "muted", { align: "end" })]} />
    </Stack>
  );
  const bottom = (
    <Stack direction="row" gap="none">
      <Button label="Restart the section" onPress={onRestart} shapes={icon("restart", 24, 24)} />
      <Button label={isPlaying ? "Pause" : "Play"} onPress={onToggle} shapes={icon(isPlaying ? "pause" : "play", 24, 24)} />
      <Canvas plain label="" width={width - BAR * 4 - 80} height={BAR} shapes={[]} />
      <Button label="Previous section" onPress={() => onSection(Math.max(0, section - 1))} shapes={icon("up", 24, 24)} />
      <Canvas plain label={place} width={80} height={BAR} shapes={[small(40, 15, place, 0xbdbdbd, { align: "center" })]} />
      <Button label="Next section" onPress={() => !isLast(chapter, section) && onSection(section + 1)} shapes={icon("down", 24, 24)} />
    </Stack>
  );

  if (isNarrow(room)) {
    return (
      <Stack gap="none" height="fill">
        {top}
        <Line width={width} />
        <Stack gap="none" direction="row">
          <Canvas plain label="" width={1} height={frame.stage.height} shapes={[]} />
          <Stack gap="none" width="fill" height="fill">
            <Stage section={current} at={reading.at} room={frame.stage} />
          </Stack>
        </Stack>
        <Line width={width} />
        <Column {...column} />
        <Line width={width} />
        {bottom}
      </Stack>
    );
  }
  const right = frame.stage.width;
  return (
    <Stack direction="row" gap="none" height="fill" width="fill">
      <Stack gap="none" height="fill" width="fill" maxWidth={width}>
        {top}
        <Line width={width} />
        <Column {...column} />
        <Line width={width} />
        {bottom}
      </Stack>
      <Line height={room.height} />
      <Stack gap="none" height="fill" width="fill">
        <Stack direction="row" gap="none">
          <Canvas plain label="" width={right - 111} height={BAR} shapes={"code" in current.stage ? [small(28, 15, current.stage.file, 0x6a6a6a)] : []} />
          <Button label="GitHub" onPress={onSource} width={111} shapes={[...icon("github", 24, 24), small(42, 15, "GITHUB")]} />
        </Stack>
        <Line width={right} />
        <Stage section={current} at={reading.at} room={frame.stage} />
        <Line width={right} />
        <Canvas plain label="This page is a Doomed app" width={right} height={BAR} shapes={[small(right - 24, 15, "MADE WITH DOOMED", 0x6a6a6a, { align: "end" })]} />
      </Stack>
    </Stack>
  );
}
