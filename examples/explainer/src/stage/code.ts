import { highlighter } from "@doomed/code";
import tsx from "@shikijs/langs-precompiled/tsx";
import { type CanvasColor, type Drawing, lerp } from "doomed";
import type { CodeStage, Cue, Step, Target } from "../lessons/types";
import { burst, glow, hand } from "./marks";
import { shift } from "./place";
import { fade, spring } from "./motion";

const colors = highlighter([tsx]);

/** A `Canvas` has no names for the colors of code. */
const CODE = { keyword: 0xff7b86, string: 0xffab70, number: 0x79b8ff, comment: 0x8a8a8a, function: 0xb392f0, type: 0x79b8ff };

interface Token {
  text: string;
  row: number;
  column: number;
  color: CanvasColor;
  /** The same token in the frame before. */
  from?: number;
}

interface Frame {
  at: number;
  lines: string[];
  tokens: Token[];
}

/** The words of code and where they are. */
function tokensOf(code: string): Token[] {
  return colors.lines("code.tsx", code).flatMap((runs, row) => {
    let column = 0;
    return runs.flatMap((run) => {
      const start = column;
      column += run.text.length;
      return [...run.text.matchAll(/\w+|[^\w\s]+/g)].map((match): Token => ({ text: match[0], row, column: start + match.index, color: run.color ? CODE[run.color] : 0xe6e6e6 }));
    });
  });
}

/** Finds the longest list of tokens that both frames have in the same order, so that those move and the others fade. */
function link(before: readonly Token[], after: readonly Token[]): void {
  const [n, m] = [before.length, after.length];
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) best[i]![j] = before[i]!.text === after[j]!.text ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (before[i]!.text === after[j]!.text) after[j++]!.from = i++;
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
}

const frame = (code: string, at: number): Frame => ({ at, lines: code.split("\n"), tokens: tokensOf(code) });

/** When a step's word comes, which is the first time after the step before it. */
function timeOf({ on }: Step, cue: Cue, after: number): number {
  if (typeof on !== "string") return cue(...on);
  for (let nth = 1; ; nth++) if (cue(on, nth) > after) return cue(on, nth);
}

interface Track {
  frames: Frame[];
  steps: { at: number; step: Step; frame: Frame }[];
  columns: number;
  rows: number;
}
const tracks = new WeakMap<CodeStage, Track>();

function trackOf(stage: CodeStage, cue: Cue): Track {
  const known = tracks.get(stage);
  if (known) return known;
  const frames = [frame(stage.code, Number.NEGATIVE_INFINITY)];
  let last = Number.NEGATIVE_INFINITY;
  const steps = stage.steps.map((step) => {
    const at = timeOf(step, cue, last);
    last = at;
    if (step.code !== undefined) {
      const next = frame(step.code, at);
      link(frames.at(-1)!.tokens, next.tokens);
      frames.push(next);
    }
    return { at, step, frame: frames.at(-1)! };
  });
  const track = {
    frames,
    steps,
    columns: Math.max(...frames.flatMap(({ lines }) => lines.map((line) => line.length))),
    rows: Math.max(...frames.map(({ lines }) => lines.length)),
  };
  tracks.set(stage, track);
  return track;
}

/** Where a target is, in rows from the middle of the code. */
export function find({ lines }: { lines: readonly string[] }, target: Target): { row: number; column: number; length: number } | undefined {
  let [text, nth] = typeof target === "string" ? [target, 1] : target;
  for (const [row, line] of lines.entries()) {
    for (let column = line.indexOf(text); column >= 0; column = line.indexOf(text, column + 1)) {
      if (--nth === 0) return { row: row - lines.length / 2, column, length: text.length };
    }
  }
}

const DIM = 0.35;
const isLit = (focus: readonly string[] | null | undefined, line: string) => !focus || focus.some((text) => line.includes(text));

export interface Type {
  size: "sm" | "md";
  width: number;
  line: number;
}
export const LARGE: Type = { size: "md", width: 10.8, line: 29 };
export const SMALL: Type = { size: "sm", width: 8.4, line: 22 };

const PAD = 28;

export function codeSize(stage: CodeStage, cue: Cue, type: Type): { width: number; height: number } {
  const { columns, rows } = trackOf(stage, cue);
  return { width: Math.ceil(columns * type.width) + PAD * 2, height: rows * type.line + PAD * 2 + (stage.below ? stage.below.height + PAD : 0) };
}

/** The code at a time: words that stay move to their new place, and the others come and go. */
export function drawCode(stage: CodeStage, cue: Cue, t: number, type: Type): Drawing[] {
  const track = trackOf(stage, cue);
  const { width, height } = codeSize(stage, cue, type);
  const middle = (stage.below ? height - stage.below.height - PAD : height) / 2;
  const now = Math.max(0, track.frames.findLastIndex((f) => t >= f.at));
  const place = (row: number, column: number): [x: number, y: number] => [PAD + column * type.width, middle + row * type.line];

  const dims = track.steps.filter(({ at, step }) => step.focus !== undefined && t >= at);
  const [before, dim] = [dims.at(-2), dims.at(-1)];
  const bright = (line: string) => {
    if (!dim) return 1;
    const [from, to] = [isLit(before?.step.focus, line) ? 1 : DIM, isLit(dim.step.focus, line) ? 1 : DIM];
    return lerp(from, to, fade(t, dim.at));
  };

  const look = (k: number, i: number): { row: number; column: number; alpha: number } => {
    const [{ at, lines, tokens }, before] = [track.frames[k]!, track.frames[k - 1]];
    const token = tokens[i]!;
    const [row, column] = [token.row - lines.length / 2, token.column];
    const alpha = bright(lines[token.row]!);
    if (!before) return { row, column, alpha };
    if (token.from === undefined) return { row, column, alpha: alpha * fade(t, at + 120) };
    const p = spring(t - at);
    if (p === 1) return { row, column, alpha };
    const old = look(k - 1, token.from);
    return { row: lerp(old.row, row, p), column: lerp(old.column, column, p), alpha: lerp(old.alpha, alpha, p) };
  };
  const word = (k: number, i: number, scale = 1): Drawing => {
    const { row, column, alpha } = look(k, i);
    const [x, y] = place(row, column);
    const { text, color } = track.frames[k]!.tokens[i]!;
    return { x, y: y + (type.line - type.width * 2) / 2, text, color, mono: true, size: type.size, alpha: alpha * scale };
  };

  const { at, tokens } = track.frames[now]!;
  const leaving = now > 0 ? 1 - fade(t, at, 180) : 0;
  const kept = new Set(tokens.map((token) => token.from));
  const drawings: Drawing[] = [];

  const marks = (key: "hand" | "glow") => track.steps.filter(({ at, step }) => step[key] !== undefined && t >= at);
  const glows = marks("glow");
  const lastGlow = glows[glows.length - 1];
  for (const { at, step, frame } of glows.slice(-2)) {
    const isLast = step === lastGlow!.step;
    const end = isLast ? 1 : 1 - fade(t, lastGlow!.at, 400);
    const found = step.glow && find(frame, step.glow.text);
    if (!found || end <= 0) continue;
    const [x, y] = place(found.row, found.column);
    drawings.push(...glow(x, y, found.length * type.width, type.line, step.glow!.color, end * fade(t, at, 500)));
  }
  if (leaving > 0) for (const [i] of track.frames[now - 1]!.tokens.entries()) if (!kept.has(i)) drawings.push(word(now - 1, i, leaving));
  for (const i of tokens.keys()) drawings.push(word(now, i));

  drawings.push(...pointer(marks("hand"), t, (spot) => place(spot.row, spot.column + Math.min(spot.length / 2, 3)), type));
  for (const { at, step, frame } of track.steps) {
    const found = step.burst && t >= at && t < at + 1200 && find(frame, step.burst.text);
    if (!found) continue;
    const [x, y] = place(found.row, found.column + found.length / 2);
    drawings.push(...burst(x, y, step.burst!.symbol, t - at));
  }
  if (stage.below) drawings.push(...shift(stage.below.draw(t, cue), width / 2, height - PAD - stage.below.height));
  return drawings;
}

/** The hand glides from one target to the next. */
function pointer(steps: Track["steps"], t: number, place: (spot: { row: number; column: number; length: number }) => [number, number], type: Type): Drawing[] {
  let spot: [x: number, y: number] | undefined;
  let alpha = 0;
  for (const { at, step, frame } of steps) {
    const found = step.hand ? find(frame, step.hand) : undefined;
    if (!found) alpha *= 1 - fade(t, at, 250);
    else {
      const next = place(found);
      const p = spring(t - at, 500);
      spot = spot && alpha > 0 ? [lerp(spot[0], next[0], p), lerp(spot[1], next[1], p)] : next;
      alpha = Math.max(alpha, fade(t, at, 250));
    }
  }
  return spot && alpha > 0 ? hand(spot[0], spot[1] + type.line * 0.72, alpha) : [];
}
