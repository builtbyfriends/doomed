import { type Drawing, lerp } from "doomed";
import type { Cue, DrawStage } from "../../lessons/types";
import { appWindow, card, line, title, WIDTH, words } from "../drawings";
import { burst, dots, glow, hand, ring, waves } from "../marks";
import { fade, popIn, shape, spring } from "../motion";
import { colors } from "../../colors";

const pressed = (t: number, ...times: number[]) => Math.max(0, ...times.map((at) => spring(t - at, 180) * (1 - spring(t - at - 380, 300))));

/** A key around (x, y). `down` is how far it's pressed. */
function key(x: number, y: number, width: number, label: string, down: number): Drawing[] {
  const top = y - 26 + down * 6;
  return [
    ...(down > 0 ? glow(x - width / 2, y - 26, width, 52, 0xffffff, down * 0.9) : []),
    { box: true, x: x - width / 2, y: y + 14, width, height: 18, color: 0x1a1a1a, border: "borderStrong", borderWidth: 1.5 },
    { box: true, x: x - width / 2, y: top, width, height: 52, color: down > 0.5 ? "control" : 0x000000, border: down > 0.5 ? colors.gray : "borderStrong", borderWidth: 1.5 },
    words(x, top + 15, label, { mono: true, align: "center", size: "md", alpha: lerp(0.6, 1, down) }),
  ];
}

export const keyboard: DrawStage = {
  width: WIDTH,
  height: 400,
  draw: (t, cue) => [
    ...waves(230, 130, 78, t),
    ...ring(230, 130, 104, "DOOMED > DOOMED > ", t),
    ...key(160, 330, 180, "SPACE", pressed(t, cue("space", 1), cue("space", 2))),
    ...key(284, 330, 52, "↑", pressed(t, cue("↑"))),
    ...key(342, 330, 52, "↓", pressed(t, cue("↓"))),
    ...key(410, 330, 52, "R", pressed(t, cue("r"))),
  ],
};

const FILE = { x: 92, y: 120 };

export const twoProducts: DrawStage = {
  width: WIDTH,
  height: 400,
  draw: (t, cue) => {
    const [file, app, agents, people, ten, one] = [cue("typescript"), cue("mac"), cue("agents"), cue("people"), cue("ten"), cue("one")];
    const isWritten = fade(t, agents, 900);
    return [
      ...dots(WIDTH, 400, 0.07),
      ...(t < file ? [...waves(230, 200, 78, t), ...ring(230, 200, 104, "DOOMED > DOOMED > ", t)] : []),
      ...card(FILE.x, FILE.y, 116, 140, { scale: popIn(t, file), border: "info", color: "background" }),
      ...(t > file + 200
        ? [70, 48, 60, 34, 56].map((width, i): Drawing => ({ box: true, x: 50 + (i % 3) * 8, y: 74 + i * 17, width: width * Math.min(1, 0.55 + isWritten), height: 5, color: i % 2 ? 0xff7b86 : "info", alpha: 0.8 }))
        : []),
      words(FILE.x, 200, "app.tsx", { mono: true, align: "center", color: "muted", alpha: fade(t, file) }),
      line([170, 120, lerp(170, 252, spring(t - app + 500, 500)), 120], "borderStrong", fade(t, app - 500)),
      ...appWindow(350, 120, 1, t > app + 200 ? shape("star", 319, 130, 19) : [], { scale: popIn(t, app) }),
      words(350, 200, "Shop.app", { mono: true, align: "center", color: "muted", alpha: fade(t, app) }),
      title(FILE.x, 26, t >= agents ? "written by an agent" : ""),
      title(350, 26, t >= people ? "used by you" : ""),
      ...(t >= agents ? hand(lerp(140, 88, spring(t - agents, 700)), 128, fade(t, agents)) : []),
      ...Array.from({ length: 10 }, (_, i): Drawing[] => {
        const isKept = i === 3;
        const gone = isKept ? 0 : fade(t, one + 700 + i * 90);
        const x = 41 + i * 42;
        const size = popIn(t, ten + i * 70);
        return [
          ...card(x, 300, 30, 30, { scale: size, color: isKept && t >= one ? "success" : "background", border: isKept && t >= one ? "success" : "borderStrong", alpha: 1 - gone * 0.75 }),
          ...(gone > 0 ? [line([x - 7, 293, x + 7, 307], "danger", gone), line([x + 7, 293, x - 7, 307], "danger", gone)] : []),
        ];
      }).flat(),
      words(230, 340, t >= one ? "one way" : "ten ways", { align: "center", color: "muted", mono: true, alpha: fade(t, ten + 400) }),
    ];
  },
};

/** The button from the code, running. */
export const counterBelow = {
  height: 96,
  draw: (t: number, cue: Cue): Drawing[] => {
    const down = pressed(t, cue("presses"));
    const says = cue("says");
    const loop = [cue("press", 1), cue("action", 2), cue("view", 2)];
    return [
      { box: true, x: -72, y: 4 + down * 2, width: 144, height: 40, radius: 6, color: down > 0.4 ? 0x3a3a3a : 0x1c1c1c, border: "borderStrong", borderWidth: 1 },
      words(0, 15 + down * 2, `Count: ${t >= says ? 1 : 0}`, { align: "center", bold: true }),
      ...(t >= says ? burst(40, 6, "+1", t - says) : []),
      ...(t >= cue("somebody") && t < cue("button") ? hand(18, 28 + down * 2, fade(t, cue("somebody"))) : []),
      ...["press", "action", "view"].flatMap((name, i): Drawing[] => [
        words((i - 1) * 100, 70, name.toUpperCase(), { mono: true, size: "xs", align: "center", alpha: lerp(0.3, 1, fade(t, loop[i]!)) }),
        ...(i < 2 ? [words((i - 0.5) * 100, 70, "→", { mono: true, size: "xs", align: "center", alpha: lerp(0.3, 1, fade(t, loop[i]!)) })] : []),
      ]),
    ];
  },
};

/** Where the label is for each of them. */
const LABELS: [x: number, y: number, width: number, height: number][] = [[176, 40, 128, 40], [184, 152, 68, 18], [268, 256, 68, 18]];

export const readers: DrawStage = {
  width: WIDTH,
  height: 420,
  draw: (t, cue) => {
    const times = [cue("you"), cue("screen"), cue("agent")];
    const all = cue("same");
    const forgot = cue("without");
    const rows: Drawing[][] = [
      [{ box: true, x: 176, y: 40, width: 128, height: 40, radius: 6, color: 0x1c1c1c, border: "borderStrong" }, words(240, 51, "Count: 3", { align: "center", bold: true })],
      [words(176, 152, "“Count: 3, button”", { mono: true })],
      [words(176, 234, "$ doomed map", { mono: true, color: "muted" }), words(176, 256, "- Button **Count: 3**", { mono: true })],
    ];
    return [
      ...["You", "Screen reader", "Agent"].flatMap((name, i): Drawing[] => {
        const on = fade(t, times[i]!);
        const y = 20 + i * 100;
        return [
          { box: true, x: 10, y, width: 440, height: 82, color: "background", border: t >= times[i]! && t < (times[i + 1] ?? all) ? 0xffffff : "border", alpha: lerp(0.35, 1, on) },
          words(28, y + 32, name.toUpperCase(), { mono: true, size: "xs", color: "muted" }),
          ...(t >= all && t < forgot ? glow(...LABELS[i]!, colors.marker, fade(t, all)) : []),
          ...rows[i]!.map((drawing) => ({ ...drawing, alpha: on }) as Drawing),
        ];
      }),
      words(28, 346, "<Press onPress={…} />", { mono: true, alpha: fade(t, forgot) }),
      line([28, 368, lerp(28, 70, fade(t, forgot + 500)), 368], "danger", fade(t, forgot + 500)),
      words(28, 380, "Property 'label' is missing", { mono: true, color: "danger", alpha: fade(t, cue("compile")) }),
    ];
  },
};
