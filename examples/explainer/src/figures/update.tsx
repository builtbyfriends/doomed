import type { Drawing } from "doomed";
import { Figure, type Progress, type Step } from "../components/figure";
import { box, line, packet, words } from "../components/shapes";

const STEPS: Step[] = [
  { name: "Send the difference", text: "The server sends only the bytes that changed, signed with your key." },
  { name: "Build version 2", text: "The app puts the difference into a copy of its own executable, and checks the signature." },
  { name: "Start version 2", text: "Version 2 starts beside version 1. Nobody sees it yet." },
  { name: "Hand over the state", text: "Version 1 stops and gives its state to version 2: the count, the scroll position, the text that someone is typing." },
  { name: "Draw", text: "Version 2 draws in the same window. The window was never closed." },
];

function draw(progress: Progress): Drawing[] {
  const [sent, built, started, handed, drawn] = [0, 1, 2, 3, 4].map(progress) as [number, number, number, number, number];
  const isNew = drawn > 0.5;
  return [
    box(130, 6, 180, 40),
    words(220, 17, "Update server", "text", { align: "center" }),
    line([220, 46, 220, 84], "border"),
    // The computer
    box(8, 84, 424, 290, { color: "background", border: "border" }),
    words(24, 96, "Your computer", "muted"),
    // The window process
    box(24, 122, 392, 108),
    words(40, 132, "Window process", "muted"),
    words(400, 132, "keeps running", "success", { align: "end" }),
    { box: true, x: 150, y: 164, width: 140, height: 44, radius: 8, color: isNew ? "accent" : "control" },
    words(220, 177, "Count: 3", isNew ? "onAccent" : "text", { bold: true, align: "center" }),
    // The two versions
    line([120, 262, 120, 230], handed < 1 ? "success" : "border"),
    line([320, 262, 320, 230], drawn > 0 ? "success" : "border"),
    box(24, 262, 184, 92, { alpha: 1 - handed * 0.7 }),
    words(40, 274, "App process", "muted", { alpha: 1 - handed * 0.7 }),
    words(40, 296, "version 1", "text", { bold: true, alpha: 1 - handed * 0.7 }),
    words(40, 322, handed < 1 ? "count: 3" : "stopped", "muted", { mono: true, alpha: 1 - handed * 0.5 }),
    ...(built > 0
      ? [
          box(232, 262, 184, 92, { border: started > 0 ? "accent" : "border", alpha: built }),
          { box: true as const, x: 232, y: 350, width: 184 * built, height: 4, radius: 2, color: "accent" as const, alpha: 1 - started },
          words(248, 274, started > 0 ? "App process" : "Executable", "muted", { alpha: built }),
          words(248, 296, "version 2", "text", { bold: true, alpha: built }),
          words(248, 322, handed === 1 ? "count: 3" : started > 0 ? "waiting" : "", "muted", { mono: true }),
        ]
      : []),
    ...packet([220, 50], [320, 300], sent, "difference"),
    ...packet([116, 330], [324, 330], handed, "count: 3", "success"),
    ...packet([320, 280], [220, 200], drawn, "drawing"),
  ];
}

export const UpdateFigure = () => <Figure id="update" label="An update" start="Publish version 2" steps={STEPS} height={382} draw={draw} />;
