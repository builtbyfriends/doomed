import { test } from "doomed/test";
import { drawStage } from "./components/lesson";
import { CHAPTERS, sectionsOf } from "./lessons";
import { paragraphsOf } from "./lessons/words";
import { lengthOf } from "./player/layout";
import { find } from "./stage/code";
import TIMES from "./voice/times.json";

const SECTIONS = CHAPTERS.flatMap((_, chapter) => sectionsOf(chapter));

test("The voice has a time for each word, one after the other", (t) => {
  for (const { id, text } of SECTIONS) {
    const times = (TIMES as Record<string, number[]>)[id]!;
    t.equal(`${id}: ${times.length / 2}`, `${id}: ${paragraphsOf(text).flat().length}`);
    const starts = times.filter((_, i) => i % 2 === 0);
    t.equal(starts, [...starts].sort((a, b) => a - b));
  }
});

test("Each stage can be drawn at any time", (t) => {
  for (const section of SECTIONS) {
    for (const room of [{ width: 390, height: 350 }, { width: 900, height: 800 }]) {
      for (let at = 0; at <= lengthOf(section); at += 500) {
        const numbers = JSON.stringify(drawStage(section, at, room).shapes);
        // JSON has null for a number that isn't one.
        if (numbers.includes("null")) t.equal(`${section.id} at ${at}`, "only numbers");
      }
    }
  }
});

test("Each step of a code stage points at something that's there", (t) => {
  for (const { id, stage } of SECTIONS) {
    if (!("steps" in stage)) continue;
    let lines = stage.code.split("\n");
    for (const { code, hand, glow, burst, focus } of stage.steps) {
      if (code !== undefined) lines = code.split("\n");
      for (const target of [hand, glow?.text, burst?.text]) if (target && !find({ lines }, target)) t.equal(`${id}: ${String(target)}`, "in the code");
      for (const text of focus ?? []) if (!lines.some((line) => line.includes(text.split("\n")[0]!))) t.equal(`${id}: ${text}`, "in the code");
    }
  }
});

test("Space starts, stops, and goes on to the next section", (t) => {
  t.press("Get started");
  t.press("Play");
  t.wait(2);
  t.press("Pause");
  t.press("Play");
  t.wait(60);
  t.sees("Press Space to continue");
  t.press("Press Space to continue");
  t.sees("Pause");
  t.press("All chapters");
  t.sees("Continue");
});

test("The speed goes around", (t) => {
  t.press("Get started");
  for (const speed of [1, 1.25, 1.5, 2, 0.75]) t.press(`Speed: ${speed}`);
  t.sees("Speed: 1");
});
