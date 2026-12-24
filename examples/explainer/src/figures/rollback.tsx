import type { Drawing } from "doomed";
import { Figure, type Progress, type Step } from "../components/figure";
import { box, line, words } from "../components/shapes";

const STEPS: Step[] = [
  { name: "Version 2 takes over", text: "Version 2 has a bug that no test found. It gets the state, and draws." },
  { name: "Five seconds on trial", text: "Doomed keeps version 1 and watches version 2 for five seconds.", time: 2600 },
  { name: "It breaks", text: "Version 2 has an error that nothing catches, and its process stops. The window process is another process, so the window stays.", time: 1300 },
  { name: "Version 1 is back", text: "Version 1 starts again with the state that it handed over. The same version 2 isn't tried again. The next update still applies." },
];

function draw(progress: Progress): Drawing[] {
  const [taken, trial, broken, back] = [0, 1, 2, 3].map(progress) as [number, number, number, number];
  const isBroken = broken > 0;
  const shows = taken < 0.5 || back > 0.5 ? 1 : 2;
  const second = shows === 2;
  return [
    box(24, 8, 392, 108),
    words(40, 18, "Window process", "muted"),
    words(400, 18, "keeps running", "success", { align: "end" }),
    { box: true, x: 150, y: 50, width: 140, height: 44, radius: 8, color: second ? "accent" : "control", alpha: isBroken && back < 0.5 ? 0.4 : 1 },
    words(220, 63, "Count: 3", second ? "onAccent" : "text", { bold: true, align: "center" }),
    line([120, 148, 120, 116], shows === 1 ? "success" : "border"),
    line([320, 148, 320, 116], second && !isBroken ? "success" : "border"),
    box(24, 148, 184, 70, { border: shows === 1 ? "success" : "border" }),
    words(40, 158, "version 1", "text", { bold: true }),
    words(40, 184, shows === 1 ? "in the window" : "kept", "muted"),
    box(232, 148, 184, 70, { border: isBroken ? "danger" : second ? "accent" : "border" }),
    words(248, 158, "version 2", "text", { bold: true }),
    words(248, 184, isBroken ? "stopped" : second ? "in the window" : "ready", isBroken ? "danger" : "muted"),
    // The trial
    { box: true, x: 24, y: 240, width: 392, height: 6, radius: 3, color: "control" },
    { box: true, x: 24, y: 240, width: 392 * 0.72 * trial, height: 6, radius: 3, color: isBroken ? "danger" : "accent" },
    words(24, 254, "0 s", "muted"),
    words(416, 254, "5 s", "muted", { align: "end" }),
  ];
}

export const RollbackFigure = () => <Figure id="rollback" label="A broken update" start="Publish a broken version" steps={STEPS} height={276} draw={draw} />;
